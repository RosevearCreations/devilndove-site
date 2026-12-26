"""Offline integration of the real telemetry producer and production probe."""
import contextlib, io, json, os, subprocess, unittest
from unittest.mock import patch
from pathlib import Path
import p1_live_sysop_source_probe as source

SHA="a"*40
ROOT=Path(__file__).resolve().parents[1]

class SourceAcceptance(unittest.TestCase):
    def exercise(self, fault=""):
        # Synthetic signing identity only. Private material stays in the child.
        worker="""
import { generateKeyPairSync } from 'node:crypto';
import { handleBuild423Telemetry, SYSOP_TELEMETRY_PATH } from './functions/api/_lib/sysopTelemetry423.mjs';
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const env={CF_PAGES_COMMIT_SHA:'a'.repeat(40),ROSEVEAR_SYSOP_TELEMETRY_PRIVATE_KEY_PEM:privateKey.export({format:'pem',type:'pkcs8'})};
import {onRequest} from './functions/api/_lib/ql336-owned-shell.mjs';
const hold=await onRequest({request:new Request('https://synthetic.invalid/api/integration/v1/shell/health')});
const responses=[];
for(const challenge of ['b'.repeat(64),'c'.repeat(64)]){
 const request=new Request('https://synthetic.invalid'+SYSOP_TELEMETRY_PATH,{headers:{'x-rosevear-telemetry-challenge':challenge}});
 const res=await handleBuild423Telemetry({request,env});
 responses.push([res.status,await res.json(),res.headers.get('cache-control')]);
}
console.log(JSON.stringify([publicKey.export({format:'pem',type:'spki'}),responses,[hold.status,await hold.json(),hold.headers.get("cache-control")]]));
"""
        key,results,hold=json.loads(subprocess.check_output(["node","--input-type=module","-e",worker],cwd=ROOT))
        if fault=="replay": results[1]=results[0]
        if fault=="cache": results[0][2]="x-no-store"
        if fault=="extra": results[0][1]["unexpected"]=True
        if fault=="tamper": results[0][1]["payload"]["metrics"]["requests"]=1
        def request(origin,path,method="GET",headers=None):
            if path=="/release-version.json":
                return 200,dict(branch="main",source_sha="d"*40 if fault=="marker" else SHA),""
            if path.startswith("/api/"):
                if fault=="private": return 200,{},""
                if fault=="outage": return 503,{},"no-store"
                if fault=="unexpected": hold[1]["unexpected"]=True
                if fault=="cached_hold": hold[2]="public"
                return hold
            if method=="POST": return 405,{},""
            if "?" in path: return 404,{},""
            if not headers or "invalid" in headers.values(): return 400,{},""
            return results.pop(0)
        with patch.object(source,"request",request), patch.object(source.secrets,"token_hex",side_effect=["b"*64,"c"*64,"d"*64]), patch.dict(os.environ,DND_EXPECTED_MAIN_SHA="f"*40 if fault=="revision" else SHA), contextlib.redirect_stdout(io.StringIO()):
            report=source.probe("https://synthetic.invalid",key.encode())
        self.assertNotIn("probe_error",report)
        self.assertFalse(report["central_ack_verified"] or report["private_peer_verified"])
        return report["source_acceptance_pass"]

    def test_only_job_log_is_captured_as_raw_bytes(self):
        raw=b"\\x1b[31mexample\\x1b[0m"
        with patch.object(source.subprocess,"check_output",return_value=raw) as run:
            self.assertEqual(source.gh(f"repos/{source.REPO}/actions/jobs/12/logs"),raw)
            self.assertIn("--allow-escape-sequences",run.call_args.args[0])
            source.gh(f"repos/{source.REPO}/actions/runs/12/jobs")
            self.assertNotIn("--allow-escape-sequences",run.call_args.args[0])

    def test_source_only(self):
        self.assertTrue(self.exercise())
    def test_rejections(self):
        for fault in ("replay","cache","extra","tamper","marker","private","revision","outage","unexpected","cached_hold"):
            with self.subTest(fault=fault):
                self.assertFalse(self.exercise(fault))
    def test_invalid_revision(self):
        with patch.dict(os.environ,DND_EXPECTED_MAIN_SHA="main"), self.assertRaises(ValueError):
            source.expected_revision()

if __name__=="__main__": unittest.main()
