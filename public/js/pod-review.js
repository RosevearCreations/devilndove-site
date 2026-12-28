// #1173. Isolated, pre-checkout manufacturing decisions. Never a dispatch authority.
const modes = new Set(['IN_HOUSE','PRINT_ON_DEMAND','HYBRID','SPECIAL_ORDER']);
const positive = n => Number.isSafeInteger(n) && n > 0;
const key = s => typeof s === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(s);

export function planLine(line, workshop, offers = []) {
  const decision = (route, reason, supplier = null, selectionKey = null) => Object.freeze({
    route, reason, supplier, selectionKey, dispatchAllowed:false, stockReserved:false
  });
  const hold = reason => decision('HOLD', reason);
  if (!line || !modes.has(line.mode) || !positive(line.productId) ||
      !key(line.variant) || !positive(line.quantity)) return hold('INVALID_LINE');
  if (line.stage !== 'QUOTE') return hold('KEEP_EXISTING_COMMITMENT');
  if (line.private !== false || line.approved !== true) return hold('RESTRICTED');
  if (line.mode === 'SPECIAL_ORDER') return hold('MANUAL_QUOTE');
  if (line.mode !== 'PRINT_ON_DEMAND') {
    if (workshop?.available === true && Number.isSafeInteger(workshop.remaining) &&
        workshop.remaining >= line.quantity) return decision('IN_HOUSE','CAPACITY_AVAILABLE');
    if (line.mode === 'IN_HOUSE' || line.overflowApproved !== true)
      return hold('WORKSHOP_REVIEW');
  }
  if (!positive(line.retailCadCents) || !positive(line.maxDays) ||
      !key(line.destination) || !key(line.designRevision) || !Array.isArray(offers))
    return hold('INCOMPLETE_QUOTE');
  const eligible = offers.filter(o => o && key(o.supplier) && o.enabled === true &&
    o.finishedGoods === true && o.approved === true && o.qualityApproved === true &&
    o.marginApproved === true && o.quoteCurrent === true &&
    o.productId === line.productId && o.variant === line.variant &&
    o.designRevision === line.designRevision && o.destination === line.destination &&
    o.quantity === line.quantity && o.retailCadCents === line.retailCadCents &&
    positive(o.days) && o.days <= line.maxDays && positive(o.landedCadCents));
  // Only prefer local production for equally priced, qualifying offers.
  eligible.sort((a,b) => a.landedCadCents-b.landedCadCents ||
    Number(b.country==='CA')-Number(a.country==='CA') || a.days-b.days);
  return eligible.length ? decision('PRINT_ON_DEMAND','REVIEW_REQUIRED',eligible[0].supplier,eligible[0].selectionKey)
                         : hold('NO_APPROVED_MATCH');
}

const check=(ok,reason)=>{if(!ok)throw new Error(reason)};
function int(value,max=1_000_000_000,min=0){
 check(Number.isSafeInteger(value)&&value>=min&&value<=max,'INVALID_AMOUNT_OR_ID');
 return value;
}
const id=n=>int(n,Number.MAX_SAFE_INTEGER,1);
function age(stamp,asOf,maxAge){
 check(Number.isSafeInteger(stamp)&&stamp>0&&Number.isSafeInteger(asOf)&&stamp<=asOf&&asOf-stamp<=maxAge,'STALE_OR_FUTURE');
}
const day=86400000;

// A complete snapshot covers exactly one selected shop/blueprint/provider.
// Only explicitly selected variants can enter it. Absences are retained for review.
export function stage({shopId,blueprint,provider,selected,variants,observedAt,complete},previous=[],asOf=Date.now()){
 age(observedAt,asOf,day);
 check(complete===true && Array.isArray(variants)&&variants.length<=2000,'INCOMPLETE_CATALOGUE');
 check(Array.isArray(selected)&&selected.length>0&&selected.length<=500,'INVALID_SELECTION');
 const prefix=['printify',id(shopId),id(blueprint),id(provider)].join('/')+'/';
 const wanted=new Set(selected.map(id));
 check(wanted.size===selected.length,'DUPLICATE_SELECTION');
 const rows=new Map(), prior=new Map();
 for(const item of previous){
  check(item.key===prefix+id(item.variantId)&&!prior.has(item.variantId)&&
    Number.isSafeInteger(item.observedAt)&&item.observedAt<=observedAt,'SNAPSHOT_CONFLICT');
  prior.set(item.variantId,item);
 }
 for(const v of variants){
  check(v.supplier==='printify'&&v.blueprint===blueprint&&v.provider===provider,'WRONG_PROVIDER');
  const variantId=id(v.variantId);
  check(!rows.has(variantId)&&typeof v.title==='string'&&v.title.trim()&&v.title.length<=250,'INVALID_VARIANT');
  rows.set(variantId,v.title.trim());
 }
 return [...new Set([...wanted,...prior.keys()])].sort((a,b)=>a-b).map(variantId=>{
  const old=prior.get(variantId);
  const status=!wanted.has(variantId)?'DESELECTED':!rows.has(variantId)?'MISSING':'STAGED';
  const title=rows.get(variantId)??old?.title??null;
  const changed=!old||old.status!==status||old.title!==title;
  check(!old||!changed||old.observedAt<observedAt,'SNAPSHOT_CONFLICT');
  return {key:prefix+variantId,variantId,status,title,observedAt,
   revision:changed?(old?id(old.revision)+1:1):id(old.revision),approved:false,published:false};
 });
}

// Amounts are integer cents. Retail excludes collected tax. Supplier freight and
// CAD costs are order totals, production and retail are per unit. No assumed tax rate.
export function quote(line,row,q,asOf=Date.now()){
 check(row?.status==='STAGED' && q.key===row.key && q.revision===row.revision,'VARIANT_REVIEW');
 age(row.observedAt,asOf,day);
 age(q.quotedAt,asOf,day);
 check(Number.isSafeInteger(q.expiresAt)&&q.expiresAt>asOf,'EXPIRED');
 for(const k of ['variant','designRevision','quantity','productId','destination','retailCadCents'])
  check(q[k]===line[k]&&q[k]!=null,'LINE_MISMATCH');
 const qty=int(line.quantity,10000,1);
 const revenue=int(line.retailCadCents,100000000,1)*qty+int(q.shippingCollectedCad);
 const gross=revenue+int(q.taxCollectedCad);
 let rate=1000000;
 if(q.currency!=='CAD'){
  check(q.currency==='USD'&&typeof q.fxSource==='string'&&q.fxSource.trim(),'FX_REQUIRED');
  age(q.fxAt,asOf,day);
  rate=int(q.cadMicrosPerUnit,10000000,1);
 }
 const supplier=int(q.unitCost,100000000,1)*qty+int(q.shippingCost)+int(q.supplierTax);
 const dueCad=Number((BigInt(supplier)*BigInt(rate)+999999n)/1000000n);
 const fees=int(q.fixedFeeCad)+Number((BigInt(gross)*BigInt(int(q.feeBps,10000))+9999n)/10000n);
 const total=dueCad+fees+int(q.packagingCad)+int(q.handlingCad);
 const profit=revenue-total;
 const minBps=int(q.minimumMarginBps,10000);
 const marginApproved=profit>=int(q.minimumProfitCad)&&BigInt(profit)*10000n>=BigInt(revenue)*BigInt(minBps);
 const cashGap=Math.max(0,dueCad-int(q.settledSupplierFundsCad));
 return {revenue,gross,dueCad,fees,total,profit,marginBps:Math.floor(profit*10000/revenue),
  marginApproved,cashGap,reviewOnly:true,dispatchAllowed:false};
}

// POD-004. Metadata only, whole pixels at template resolution, no scaling.
function artworkCheck(line,row,art){
 const dim=n=>Number.isSafeInteger(n)&&n>0&&n<=100000;
 const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
 if(!art)return 'MISSING_PROOF';
 if(art.key!==row.key||art.revision!==row.revision||art.productId!==line.productId||
    art.variant!==line.variant||art.designRevision!==line.designRevision)return 'WRONG_DESIGN';
 const {original,derivative,proof,area,x,y}=art;
 if(original?.private!==true||original.immutable!==true||!digest(original.hash)||
    derivative?.authorized!==true||derivative.source!==original.hash||
    !digest(derivative.hash)||derivative.hash===original.hash)return 'UNAPPROVED_ART';
 if(typeof area?.position!=='string'||!/^[a-z0-9_-]{1,80}$/i.test(area.position)||
    !digest(area.template)||!dim(area.width)||!dim(area.height)||!dim(derivative.width)||!dim(derivative.height)||
    ![x,y].every(n=>Number.isSafeInteger(n)&&n>=0)||
    x+derivative.width>area.width||y+derivative.height>area.height)return 'OUTSIDE_TEMPLATE';
 const expected={source:derivative.hash,template:area.template,key:row.key,revision:row.revision,
   position:area.position,x,y,width:derivative.width,height:derivative.height,
   areaWidth:area.width,areaHeight:area.height};
 if(proof?.approved!==true||!digest(proof.hash)||[original.hash,derivative.hash].includes(proof.hash)||
    Object.keys(expected).some(k=>expected[k]!==proof[k]))return 'STALE_MOCKUP';
 return 'MATCHED';
}

export function review({line,workshop,snapshot,previous,quotes},asOf=Date.now()){
 const rows=stage(snapshot,previous,asOf);
 const byId=new Map(rows.map(row=>[row.key,row]));
 const seen=new Set();
 const estimates=quotes.map(q=>{
  check(!seen.has(q.key),'DUPLICATE_QUOTE');
  seen.add(q.key);
  const economics=quote(line,byId.get(q.key),q,asOf);
  const artwork=artworkCheck(line,byId.get(q.key),q.artwork);
  return {key:q.key,economics,artwork,offer:{...line,supplier:'printify',selectionKey:q.key,enabled:q.enabled===true,
    approved:artwork==='MATCHED'&&q.mappingApproved===true,qualityApproved:q.qualityApproved===true,
    finishedGoods:q.finishedGoods===true,days:q.days,country:q.country,quoteCurrent:true,
    marginApproved:economics.marginApproved&&economics.cashGap===0,landedCadCents:economics.total}};
 });
 const decision=planLine(line,workshop,estimates.map(e=>e.offer));
 return {rows,estimates:estimates.map(({key,economics,artwork})=>({key,...economics,artwork})),decision};
}
