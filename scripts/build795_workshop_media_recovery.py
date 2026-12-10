#!/usr/bin/env python3
"""Build 795: bounded read-only Development R2 media backup and local restore.
No object keys, content, credentials or hashes are emitted. No remote writes.
"""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import re
import tempfile
import time
import urllib.request
import urllib.parse
import zipfile

BUCKETS=("devilndove-toolshed-images-dev","devilndove-caip-media-dev")
LIMIT=25
MAX_OBJECT=8*1024*1024
MAX_BYTES=64*1024*1024

def sha(data):
    return hashlib.sha256(data).hexdigest()

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        raise ValueError("Redirect refused")

class Provider:
    def __init__(self):
        account=os.environ["CLOUDFLARE_ACCOUNT_ID"]
        if not re.fullmatch("[0-9a-f]{32}",account):
            raise ValueError("Invalid account")
        self.base="https://api.cloudflare.com/client/v4/accounts/"+account+"/r2/buckets/"
        self.token=os.environ["CLOUDFLARE_API_TOKEN"]
        self.opener=urllib.request.build_opener(NoRedirect())
    def request(self,bucket,suffix,maximum):
        if bucket not in BUCKETS:
            raise ValueError("Only Development buckets allowed")
        req=urllib.request.Request(self.base+bucket+"/objects"+suffix,headers={
            "Authorization":"Bearer "+self.token,"Accept-Encoding":"identity"},method="GET")
        with self.opener.open(req,timeout=45) as response:
            data=response.read(maximum+1)
            if len(data)>maximum:
                raise ValueError("Read ceiling exceeded")
            return data,response.headers.get("ETag","").strip('"')
    def listing(self,bucket):
        raw,_=self.request(bucket,"?per_page="+str(LIMIT),2*1024*1024)
        result=json.loads(raw)
        info=result.get("result_info")
        if result.get("success") is not True or not isinstance(result.get("result"),list) or not isinstance(info,dict) or not isinstance(info.get("is_truncated"),bool):
            raise ValueError("Incomplete listing")
        return result["result"],info["is_truncated"]
    def get(self,bucket,key,size):
        if any(part in (".","..") for part in key.split("/")):
            raise ValueError("Ambiguous remote path refused")
        return self.request(bucket,"/"+urllib.parse.quote(key,safe="/"),size)

def inventory(provider,bucket):
    rows,truncated=provider.listing(bucket)
    if len(rows)>LIMIT: raise ValueError("Listing ceiling exceeded")
    objects={}
    for row in rows:
        key,size,etag=row.get("key"),row.get("size"),row.get("etag")
        if not isinstance(key,str) or not key or key in objects or type(size) is not int or size<0 or not isinstance(etag,str) or not etag:
            raise ValueError("Invalid or duplicate object metadata")
        objects[key]=(size,etag.strip('"'))
    return objects,truncated

def capture(provider,bucket,folder):
    listed,truncated=inventory(provider,bucket)
    manifest={}
    skipped=0
    total=0
    start=time.monotonic()
    backup=folder/"backup.zip"
    with zipfile.ZipFile(backup,"x",compression=zipfile.ZIP_STORED) as archive:
        for key,(size,etag) in sorted(listed.items()):
            if size>MAX_OBJECT or total+size>MAX_BYTES:
                skipped+=1
                continue
            data,received_etag=provider.get(bucket,key,size)
            if len(data)!=size or received_etag!=etag:
                raise ValueError("Source changed or incomplete read")
            name=sha(key.encode("utf-8"))
            manifest[name]={"key":key,"size":size,"sha256":sha(data)}
            archive.writestr(name,data)
            total+=size
        archive.writestr("manifest.json",json.dumps(manifest,sort_keys=True))
    captured=time.monotonic()-start
    restored=folder/"restored"
    restored.mkdir()
    start=time.monotonic()
    verify_restore(backup,restored,manifest)
    restore_seconds=time.monotonic()-start
    # Fresh independent source read for each captured key; compare bytes, not ETags alone.
    for key,(size,etag) in listed.items():
        name=sha(key.encode("utf-8"))
        if name not in manifest: continue
        data,received_etag=provider.get(bucket,key,size)
        if len(data)!=size or received_etag!=etag or sha(data)!=manifest[name]["sha256"]:
            raise ValueError("Independent source readback mismatch")
    after,after_truncated=inventory(provider,bucket)
    if after!=listed or after_truncated!=truncated:
        raise ValueError("Listing drift during rehearsal")
    return {"listed_objects":len(listed),"verified_objects":len(manifest),
            "verified_bytes":total,"skipped_by_budget":skipped,"listing_truncated":truncated,
            "complete_observed_bucket_scope":not truncated and not skipped,
            "empty_scope":not listed,"capture_seconds":round(captured,6),
            "restore_seconds":round(restore_seconds,6),"independent_source_readback":True}

def verify_restore(backup,restored,expected):
    with zipfile.ZipFile(backup) as archive:
        names=archive.namelist()
        if len(names)!=len(set(names)) or set(names)!=set(expected)|{"manifest.json"}:
            raise ValueError("Missing, extra or duplicate archive entries")
        if json.loads(archive.read("manifest.json"))!=expected:
            raise ValueError("Manifest mismatch")
        for name,record in expected.items():
            if not re.fullmatch("[0-9a-f]{64}",name) or sha(record["key"].encode("utf-8"))!=name or archive.getinfo(name).file_size!=record["size"]:
                raise ValueError("Invalid archive entry")
            data=archive.read(name)
            if sha(data)!=record["sha256"]: raise ValueError("Backup checksum mismatch")
            target=restored/name
            with target.open("xb") as stream: stream.write(data)
            if sha(target.read_bytes())!=record["sha256"]: raise ValueError("Restored checksum mismatch")

def rehearsal(provider):
    with tempfile.TemporaryDirectory(prefix="workshop-795-") as tmp:
        root=Path(tmp)
        report={}
        for i,bucket in enumerate(BUCKETS):
            folder=root/str(i);folder.mkdir()
            report[bucket]=capture(provider,bucket,folder)
    verified=sum(r["verified_objects"] for r in report.values())
    return {"build":795,"state":"VERIFIED_BOUNDED_SCOPE" if verified else "NO_OBJECTS_VERIFIED",
            "buckets":report,"verified_objects":verified,"durable_backup_retained":False,
            "production_contacted":False,"remote_mutation":False,"full_media_recovery_verified":False,
            "metadata_restore_verified":False,"database_reference_completeness_verified":False}

def self_test():
    class Fixture:
        def __init__(self): self.calls=0;self.drift=False
        def listing(self,bucket):
            return [{"key":"../private-example","size":3,"etag":"fixture"}],False
        def get(self,bucket,key,size):
            self.calls+=1
            return (b"bad" if self.drift and self.calls>1 else b"abc"),"fixture"
    result=rehearsal(Fixture())
    assert result["verified_objects"]==2 and result["durable_backup_retained"] is False
    assert "../private-example" not in json.dumps(result)
    provider=Fixture();provider.drift=True
    try: rehearsal(provider)
    except ValueError: pass
    else: raise RuntimeError("Changed source accepted")
    with tempfile.TemporaryDirectory() as d:
        root=Path(d); backup=root/"backup.zip"; restored=root/"restored";restored.mkdir()
        name=sha(b"key");expected={name:{"key":"key","size":3,"sha256":sha(b"abc")}}
        with zipfile.ZipFile(backup,"w") as a:
            a.writestr("manifest.json",json.dumps(expected));a.writestr(name,b"bad")
        try: verify_restore(backup,restored,expected)
        except ValueError: pass
        else: raise RuntimeError("Tampered backup accepted")
        with zipfile.ZipFile(backup,"w") as a:
            a.writestr("manifest.json",json.dumps(expected))
        try: verify_restore(backup,restored,expected)
        except ValueError: pass
        else: raise RuntimeError("Missing backup entry accepted")
    print("BUILD 795: isolated media restoration and drift checks passed")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--development",action="store_true")
    args=p.parse_args()
    if args.self_test:
        self_test();return 0
    if not args.development: p.error("Explicit Development-only rehearsal required")
    try:
        report=rehearsal(Provider())
    except Exception as exc:
        # Never print remote URLs, keys, headers, response bodies or exception text.
        print(json.dumps({"build":795,"state":"UNAVAILABLE","error_type":type(exc).__name__,
                          "http_status":getattr(exc,"code",None),"remote_mutation":False}))
        return 2
    print(json.dumps(report,sort_keys=True))
    return 0 if report["state"]=="VERIFIED_BOUNDED_SCOPE" else 1

if __name__=="__main__":
    raise SystemExit(main())
