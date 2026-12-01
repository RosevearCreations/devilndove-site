#!/usr/bin/env python3
from pathlib import Path
import json,sys,re
R=Path(__file__).resolve().parents[1];F=[]
def t(p): return (R/p).read_text(encoding='utf-8',errors='replace')
def j(p): return json.loads(t(p))
def q(ok,msg):
    if not ok:F.append(msg)

a=j('release467-build245-csp-browser-injection-hardening.json')
p=j('current-development-authority.json')
prev=j('release467-build244-csrf-origin-protection-mutating-routes.json')
mw=t('functions/_middleware.js')
headers=t('_headers')
rel=t('functions/api/_lib/currentReliability.js')
relpage=t('admin/reliability/index.html')
road=t('docs/operations/RELEASE_467_REFINEMENT_AUTONOMOUS_BUILDS_233_248.md')
sysgate=t('scripts/current_system_gate_provenance_gate.py')

q(a.get('build')==245 and a.get('state') in ('DEVELOPMENT_CANDIDATE','PRODUCTION_GREEN'),'Build 245 authority identity/state mismatch')
if a.get('state')=='PRODUCTION_GREEN':
    q((a.get('final_closure') or {}).get('dev_sha')=='b4eeed8895a8a04247b68a626c9018caadd8c9ad','Build 245 successor closure must retain exact final dev SHA')
    q((a.get('production_checkpoint') or {}).get('main_sha')=='2312b35c5d527721219c48985325eeba8f3ecd3f','Build 245 successor closure must retain exact Production main')
q(prev.get('state')=='PRODUCTION_GREEN','Build 244 predecessor must be Production GREEN')
q((prev.get('final_closure') or {}).get('dev_sha')=='1d8111e948db0d3ee176f86a8a74e12dcdbec4e3','Build 244 final Development closure missing')
q((prev.get('production_checkpoint') or {}).get('main_sha')=='f65d13c3b9d686d5e88168dcee84f25f580b6323','Build 244 Production closure missing')
q(int(p.get('build') or 0)>=245 and p.get('state')=='DEVELOPMENT_GREEN','Current authority must retain Build 245 or a verified successor')
if int(p.get('build') or 0)==245:
    q(p.get('next_build')==246,'Build 245 successor pointer mismatch')
else:
    q((a.get('final_closure') or {}).get('dev_sha')=='b4eeed8895a8a04247b68a626c9018caadd8c9ad','Build 246+ must retain exact Build 245 Development closure')

for token in ('function randomCspNonce()','crypto.getRandomValues(bytes)','function cspForNonce(nonce)',"script-src 'self' 'nonce-", "script-src-attr 'unsafe-inline'",'X-DND-CSP-Revision',".on('script', { element(element) { element.setAttribute('nonce', nonce);"):
    q(token in mw,f'Build 245 middleware missing {token}')
# The current Admin revision rewrite must preserve nonce assignment before modifying the URL.
q("u.searchParams.set('ddrev','261201')" in mw and "element.setAttribute('src',u.pathname+u.search+u.hash)" in mw,'Admin revision delivery must preserve query and CSP nonce')
q("script-src 'self' 'unsafe-inline'" not in re.search(r'function cspForNonce\(nonce\)[\s\S]*?\n}',mw).group(0),'Runtime CSP must remove script-src unsafe-inline')
q("style-src 'self' 'unsafe-inline'" in mw,'Build 245 must retain style inline compatibility for bounded migration')
q('Content-Security-Policy-Report-Only:' in headers,'Static header layer must include stricter report-only CSP')
q("script-src 'self' https://static.cloudflareinsights.com" in headers,'Report-only policy must remove script unsafe-inline')
# Build 244 inherited correction must actually execute inside onRequest before shouldBypass.
onreq=mw[mw.index('export async function onRequest(context)'):]
q('const mutationOriginDenied = protectMutationOrigin(request);' in onreq,'Build 244 mutation guard must execute in onRequest')
q(onreq.index('const mutationOriginDenied = protectMutationOrigin(request);') < onreq.index('if (shouldBypass(pathname))'),'Mutation guard must precede bypass routing')
rel_build=re.search(r'CURRENT_RELIABILITY_BUILD\s*=\s*(\d+)',rel)
page_build=re.search(r'Release 467 • Build (\d+)',relpage)
q(rel_build and page_build and int(rel_build.group(1))==int(page_build.group(1)) and int(rel_build.group(1))>=245,'Reliability page/API identity must retain Build 245 or a verified successor')
q('Build 246 — Abuse Resistance, Session Control & Security Operations' in road,'Build 246 successor missing')
q("run_current_contract('scripts/release467_build245_gate.py','Release 467 Build 245')" in sysgate,'System Gate must invoke Build 245')
for k in ('schema_change','request_time_schema_mutation','d1_business_data_mutation','r2_mutation','provider_execution','provider_publication','product_publication','inventory_movement','finance_posting','automatic_business_action','csp_style_breaking_change','legacy_inline_event_breaking_change'):
    q(a.get('safety',{}).get(k) is False,f'Build 245 safety drift: {k}')
print('RELEASE 467 BUILD 245 CSP BROWSER INJECTION SURFACE HARDENING')
if F:
    print('FAIL');[print('-',x) for x in F];sys.exit(1)
print('PASS')
