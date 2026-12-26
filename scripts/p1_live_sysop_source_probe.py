"""Read-only production P1 challenge probe. No credentials or business data.
Original source signer evidence is recovered from successful provisioning CI;
this does not replace the receiver's independently held pin or durable ACK.
"""
import base64, hashlib, json, os, re, secrets, subprocess, tempfile, time
import urllib.request, urllib.error
from pathlib import Path

REPO="RosevearCreations/devilndove-site"
PRIOR_RELEASE="0923386b65722b875e94efdc6e10d0c843d92c78"
ORIGINS=("https://devilndove-site.pages.dev","https://devilndove.com")
PATH="/internal/rosevear/sysop/telemetry/v1"
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
opener=urllib.request.build_opener(NoRedirect())
def request(origin,path,method="GET",headers=None):
    req=urllib.request.Request(origin+path,headers={"User-Agent":"devilndove-sysop-verification/1.0","Cache-Control":"no-cache","Accept":"application/json",**(headers or {})},method=method)
    try: res=opener.open(req,timeout=15)
    except urllib.error.HTTPError as err: res=err
    with res:
        raw=res.read(20001)
        if len(raw)>20000: raise ValueError("oversized_response")
        try: body=json.loads(raw)
        except (UnicodeError,ValueError): body={}
        return res.status,body,res.headers.get("Cache-Control","")
def gh(path):
    # Provisioning job logs contain ANSI formatting. Capture them only in memory.
    # Only the two typed public evidence records below may be parsed.
    args=["gh","api",path]
    if re.fullmatch(rf"repos/{REPO}/actions/jobs/[0-9]+/logs",path):
        args.append("--allow-escape-sequences")
    return subprocess.check_output(args,timeout=40)
def original_public_key():
    runs=json.loads(gh(f"repos/{REPO}/actions/workflows/aidp-build432-cloudflare-signer-provision.yml/runs?branch=main&status=success&per_page=10"))["workflow_runs"]
    if not runs: raise ValueError("original_provisioning_run_missing")
    run=runs[0]
    if run["head_branch"]!="main" or run["event"]!="push" or run["conclusion"]!="success": raise ValueError("provisioning_provenance_invalid")
    jobs=json.loads(gh(f"repos/{REPO}/actions/runs/{run['id']}/jobs"))["jobs"]
    job=next(j for j in jobs if j["name"]=="Provision Cloudflare Ed25519 telemetry signer" and j["conclusion"]=="success")
    log=gh(f"repos/{REPO}/actions/jobs/{job['id']}/logs").decode("utf8","replace")
    fingerprints=set(re.findall(r"BUILD432_DEVIL_SPKI_SHA256=([a-f0-9]{64})\s*$",log,re.M))
    keys=set(re.findall(r"BUILD432_DEVIL_PUBLIC_KEY_PEM_B64=([A-Za-z0-9+/=]+)\s*$",log,re.M))
    if len(fingerprints)!=1 or len(keys)!=1: raise ValueError("original_public_evidence_ambiguous")
    pem=base64.b64decode(keys.pop(),validate=True)
    if not pem.startswith(b"-----BEGIN PUBLIC KEY-----") or len(pem)>1024: raise ValueError("not_public_key")
    der=subprocess.check_output(["openssl","pkey","-pubin","-outform","DER"],input=pem,stderr=subprocess.DEVNULL)
    fp=fingerprints.pop()
    if hashlib.sha256(der).hexdigest()!=fp: raise ValueError("original_public_fingerprint_mismatch")
    return pem,fp,run["id"]
def verify(pem,payload,sig):
    raw=json.dumps(payload,sort_keys=True,separators=(",",":"),ensure_ascii=False).encode()
    if not isinstance(sig,str) or not re.fullmatch(r"[a-f0-9]{128}",sig): return False
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp)
        (root/"public.pem").write_bytes(pem)
        (root/"message").write_bytes(raw)
        (root/"sig").write_bytes(bytes.fromhex(sig))
        return subprocess.run(["openssl","pkeyutl","-verify","-pubin","-inkey",str(root/"public.pem"),"-rawin","-in",str(root/"message"),"-sigfile",str(root/"sig")],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0
def expected_revision():
    # Never use the site under test as its own source of release authority.
    revision=os.environ.get("DND_EXPECTED_MAIN_SHA",PRIOR_RELEASE)
    if not re.fullmatch(r"[a-f0-9]{40}",revision):
        raise ValueError("invalid_expected_main_sha")
    return revision

def probe(origin,pem):
    expected=expected_revision()
    report={"origin":origin,"expected_commit":expected,"source_signed_verified":False,"central_ack_verified":False,"private_peer_verified":False}
    try:
        marker_status,marker,_=request(origin,"/release-version.json")
        report["release_marker_matches"]=marker_status==200 and marker.get("source_sha")==expected and marker.get("branch")=="main"
        proofs=[]
        for _ in range(2):
            challenge=secrets.token_hex(32)
            code,body,cache=request(origin,PATH,headers={"x-rosevear-telemetry-challenge":challenge})
            p=body.get("payload",{})
            now=int(time.time()*1000)
            report["http_status"]=code
            report["signed_commit"]=p.get("sourceCommit") if re.fullmatch(r"[a-f0-9]{40}",str(p.get("sourceCommit",""))) else None
            shape=set(body)=={"payload","signature"} and set(p)=={"schema","protocolVersion","appId","sourceCommit","eventId","nonce","challenge","issuedAtMs","expiresAtMs","state","metricsWindowSeconds","metrics","sysop","dataClass","tenantId","authorizesAction"}
            scope=shape and p.get("schema")=="rosevear.sysop.statistics.v1" and p.get("protocolVersion")=="1.2" and p.get("appId")=="devilndove" and p.get("challenge")==challenge and p.get("dataClass")=="NON_SENSITIVE_AGGREGATE" and p.get("tenantId") is None and p.get("authorizesAction") is False
            metrics=p.get("metrics",{})
            sysop=p.get("sysop",{})
            scope=scope and set(metrics)=={"requests","serverErrors","jobsCompleted","jobsFailed","queueDepth","latencyP95Ms","activeSessions"} and all(v is None or type(v) is int and 0<=v<=2147483647 for v in metrics.values()) and set(sysop)=={"eventKind","observedAtMs","processUptimeSec","restartCount","lastRestartAtMs","bootTimeMs","rebootIsIndependentlyWitnessed"} and sysop.get("eventKind")=="HEARTBEAT" and sysop.get("bootTimeMs") is None and sysop.get("rebootIsIndependentlyWitnessed") is False
            scope=scope and p.get("state")=="UNKNOWN" and p.get("metricsWindowSeconds")==60
            scope=scope and sysop.get("observedAtMs")==p.get("issuedAtMs") and all(sysop.get(k) is None for k in ("processUptimeSec","restartCount","lastRestartAtMs"))
            scope=scope and isinstance(p.get("eventId"),str) and bool(re.fullmatch(r"[a-f0-9]{32}",p["eventId"]))
            i,e=p.get("issuedAtMs"),p.get("expiresAtMs")
            fresh=type(i) is int and type(e) is int and now-90000<=i<=now+2000 and e==i+60000 and now<e
            nonce=p.get("nonce","")
            signed=bool(pem and code==200 and verify(pem,p,body.get("signature")))
            report["signature_against_original_provisioning_key"]=signed
            proofs.append((signed and scope and fresh and report["signed_commit"]==expected and isinstance(nonce,str) and bool(re.fullmatch(r"[a-f0-9]{32}",nonce)) and "no-store" in {v.strip().lower() for v in cache.split(",")},nonce,p.get("eventId")))
        report["distinct_challenges_and_events"]=proofs[0][1]!=proofs[1][1] and proofs[0][2]!=proofs[1][2]
        report["source_signed_verified"]=all(x[0] for x in proofs) and report["distinct_challenges_and_events"] and report["release_marker_matches"]
        report["missing_challenge_status"]=request(origin,PATH)[0]
        report["invalid_challenge_status"]=request(origin,PATH,headers={"x-rosevear-telemetry-challenge":"invalid"})[0]
        report["method_denial_status"]=request(origin,PATH,"POST")[0]
        report["query_scope_denial_status"]=request(origin,PATH+"?test=1",headers={"x-rosevear-telemetry-challenge":secrets.token_hex(32)})[0]
        status,private,cache=request(origin,"/api/integration/v1/shell/health")
        report["private_unauthorized_status"]=status
        # A platform outage or an HTML error must not count as the shell's explicit hold.
        report["private_shell_hold"]=status==503 and private=={
            "status":"HOLD_ORIGINAL_SIGNER_CHILD_ISOLATION_AND_TEST_APPROVAL",
            "contract":"rosevear.shell.nonproduction.v1","shell_id":"devilndove",
            "connection_state":"DISCONNECTED / HOLD","authenticated":False,
            "child_data_included":False,"customer_data_included":False,
            "provider_operations_enabled":False,"original_source_signer_verified":False
        } and "no-store" in {v.strip().lower() for v in cache.split(",")}
        report["negative_checks_pass"]=report["missing_challenge_status"]==400 and report["invalid_challenge_status"]==400 and report["method_denial_status"]==405 and report["query_scope_denial_status"]==404 and (status in (401,403) or report["private_shell_hold"])
    except Exception as exc: report["probe_error"]=type(exc).__name__
    report["source_acceptance_pass"]=bool(report["source_signed_verified"] and report.get("negative_checks_pass") and "probe_error" not in report)
    print("P1_LIVE_SOURCE_PROBE",json.dumps(report,sort_keys=True))
    return report
if __name__=="__main__":
    pem=None
    try:
        pem,fp,run=original_public_key()
        print("P1_ORIGINAL_SOURCE_PUBLIC_KEY_EVIDENCE",json.dumps({"run_id":run,"fingerprint_verified":True}))
    except Exception as exc: print("P1_ORIGINAL_SOURCE_KEY_EVIDENCE_UNAVAILABLE",type(exc).__name__)
    reports=[probe(origin,pem) for origin in ORIGINS]
    if "DND_EXPECTED_MAIN_SHA" in os.environ and not all(r["source_acceptance_pass"] for r in reports):
        raise SystemExit(1)
