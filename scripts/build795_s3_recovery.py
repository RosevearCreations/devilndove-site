#!/usr/bin/env python3
"""Use only scoped S3 object-read credentials and the two Development buckets."""
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from build795_workshop_media_recovery import BUCKETS,LIMIT,rehearsal

class S3Provider:
    def __init__(self):
        account=os.environ["CLOUDFLARE_ACCOUNT_ID"]
        if not re.fullmatch("[a-f0-9]{32}",account): raise ValueError("Invalid account")
        if not os.environ.get("AWS_ACCESS_KEY_ID") or not os.environ.get("AWS_SECRET_ACCESS_KEY"):
            raise RuntimeError("SCOPED_R2_CREDENTIAL_REQUIRED")
        self.endpoint="https://"+account+".r2.cloudflarestorage.com"
    def call(self,bucket,*args):
        if bucket not in BUCKETS: raise ValueError("Development bucket required")
        result=subprocess.run(["aws","--no-cli-pager","--no-paginate","--endpoint-url",self.endpoint,"--region","auto","--output","json","s3api",*args,"--bucket",bucket],capture_output=True,check=True,timeout=90)
        return json.loads(result.stdout)
    def listing(self,bucket):
        result=self.call(bucket,"list-objects-v2","--max-keys",str(LIMIT))
        if type(result.get("IsTruncated")) is not bool: raise ValueError("Incomplete listing")
        return [{"key":v["Key"],"size":v["Size"],"etag":v["ETag"].strip('"')} for v in result.get("Contents",[])],result["IsTruncated"]
    def get(self,bucket,key,size):
        with tempfile.TemporaryDirectory(prefix="dnd-s3-") as tmp:
            target=Path(tmp)/"object"
            meta=self.call(bucket,"get-object","--key="+key,"--range","bytes=0-"+str(max(size-1,0)),str(target)) if size else self.call(bucket,"get-object","--key="+key,str(target))
            if target.stat().st_size!=size: raise ValueError("Unexpected bytes")
            return target.read_bytes(),meta["ETag"].strip('"')

def main():
    os.umask(0o077)
    if os.environ.get("GITHUB_REF")!="refs/heads/dev": raise ValueError("Development only")
    if not os.environ.get("AWS_ACCESS_KEY_ID") or not os.environ.get("AWS_SECRET_ACCESS_KEY"):
        print(json.dumps({"build":795,"state":"SCOPED_R2_CREDENTIAL_REQUIRED","remote_mutation":False}));return 2
    try:
        report=rehearsal(S3Provider())
    except Exception as exc:
        print(json.dumps({"build":795,"state":"UNAVAILABLE","error_type":type(exc).__name__,"remote_mutation":False}));return 2
    report["source_method"]="SCOPED_READ_ONLY_S3"
    print(json.dumps(report,sort_keys=True))
    return 0 if report["state"]=="VERIFIED_BOUNDED_SCOPE" else 1
if __name__=="__main__":raise SystemExit(main())
