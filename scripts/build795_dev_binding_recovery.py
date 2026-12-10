#!/usr/bin/env python3
"""Build 795 recovery path: temporary expiring Development binding, aggregate evidence only."""
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import tempfile
import time
import urllib.request
import urllib.error
from build795_workshop_media_recovery import BUCKETS, NoRedirect, rehearsal

class BoundProvider:
    def __init__(self,url,token):
        self.url=url
        self.token=token
        self.opener=urllib.request.build_opener(NoRedirect())
    def post(self,bucket,body,maximum,token=None):
        body={"bucket": "product" if bucket==BUCKETS[0] else "private",**body}
        if bucket not in BUCKETS: raise ValueError("Development only")
        req=urllib.request.Request(self.url,data=json.dumps(body).encode(),headers={"Content-Type":"application/json","x-recovery-token":token or self.token},method="POST")
        with self.opener.open(req,timeout=45) as r:
            data=r.read(maximum+1)
            if len(data)>maximum: raise ValueError("Bound exceeded")
            return data,r.headers.get("ETag","").strip('"')
    def listing(self,bucket):
        raw,_=self.post(bucket,{"action":"list"},2*1024*1024)
        value=json.loads(raw)
        if value.get("ok") is not True or type(value.get("truncated")) is not bool or not isinstance(value.get("objects"),list): raise ValueError("Invalid listing")
        return value["objects"],value["truncated"]
    def get(self,bucket,key,size):
        return self.post(bucket,{"action":"get","key":key,"size":size},size)
    def prove_denial(self):
        try: self.post(BUCKETS[0],{"action":"list"},1000,"0"*64)
        except urllib.error.HTTPError as e:
            if e.code==403:return
            raise
        raise ValueError("Unauthorized request accepted")

def main():
    os.umask(0o077)
    if os.environ.get("GITHUB_REF")!="refs/heads/dev": raise ValueError("Development branch only")
    account=os.environ["CLOUDFLARE_ACCOUNT_ID"]
    if not re.fullmatch("[a-f0-9]{32}",account): raise ValueError("Invalid account")
    auth=os.environ["CLOUDFLARE_API_TOKEN"]
    name="dnd-recovery-795-"+secrets.token_hex(8)
    api="https://api.cloudflare.com/client/v4/accounts/"+account+"/pages/projects"
    opener=urllib.request.build_opener(NoRedirect())
    def call(method,url,data=None):
        req=urllib.request.Request(url,data=None if data is None else json.dumps(data).encode(),headers={"Authorization":"Bearer "+auth,"Content-Type":"application/json"},method=method)
        with opener.open(req,timeout=30) as res:
            value=json.load(res)
            if value.get("success") is not True: raise ValueError("Pages control plane rejected")
            return value
    created=False
    try:
        try: call("GET",api+"/"+name)
        except urllib.error.HTTPError as e:
            if e.code!=404: raise
        else: raise ValueError("Refuse existing project")
        call("POST",api,{"name":name,"production_branch":"main"})
        created=True
        token=secrets.token_hex(32)
        template=Path("scripts/recovery/build795-dev-binding-template.js").read_text()
        with tempfile.TemporaryDirectory(prefix="dnd795-bridge-") as tmp:
            root=Path(tmp)/"site"; target=root/"functions"/"api";target.mkdir(parents=True)
            target.joinpath("read.js").write_text(template.replace("__TOKEN_HASH__",hashlib.sha256(token.encode()).hexdigest()).replace("__EXPIRES__",str(int(time.time()*1000)+12*60*1000)))
            root.joinpath("index.html").write_text("<!doctype html><title>Temporary recovery</title>")
            root.joinpath("wrangler.toml").write_text('name = "'+name+'"\ncompatibility_date = "2026-04-08"\npages_build_output_dir = "."\n'+''.join('\n[[r2_buckets]]\nbinding = "'+binding+'"\nbucket_name = "'+bucket+'"\npreview_bucket_name = "'+bucket+'"\n' for binding,bucket in zip(("PRODUCT_DEV","PRIVATE_DEV"),BUCKETS)))
            with Path(tmp).joinpath("deploy.log").open("wb") as log:
                subprocess.run(["npx","--yes","wrangler@4.129.0","pages","deploy",".","--project-name",name,"--branch","main"],cwd=root,stdout=log,stderr=log,check=True,timeout=300)
            provider=BoundProvider("https://"+name+".pages.dev/api/read",token)
            for attempt in range(12):
                try: provider.prove_denial();break
                except (urllib.error.URLError,TimeoutError):
                    if attempt==11:raise
                    time.sleep(3)
            report=rehearsal(provider)
            report["temporary_binding_denial_verified"]=True
            report["source_method"]="EXPIRING_DEVELOPMENT_BINDING"
    finally:
        if created: call("DELETE",api+"/"+name)
    report["temporary_binding_removed"]=True
    print(json.dumps(report,sort_keys=True))
    return 0 if report["state"]=="VERIFIED_BOUNDED_SCOPE" else 1

if __name__=="__main__":
    try: raise SystemExit(main())
    except Exception as exc:
        print(json.dumps({"build":795,"state":"UNAVAILABLE","error_type":type(exc).__name__,"http_status":getattr(exc,"code",None)}))
        raise SystemExit(2)
