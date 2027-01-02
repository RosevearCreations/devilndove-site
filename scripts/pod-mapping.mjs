import {areaEvidence} from './pod-areas.mjs';
import {checkNativeOrder} from './pod-order-check.mjs';

const id=n=>Number.isSafeInteger(n)&&n>0;
const digest=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const summary=p=>({product:p.product,sku:p.sku,at:p.at,route:p.route,price:p.price,units:p.units});
const fresh=at=>Date.now()-at>=0&&Date.now()-at<86400000;

// Attestation records are private evidence, never manufacturing or payment authority.
export async function mapping({db,actor,input,reply,read,write,prefix,types,exact}){
 const {design,revision,type,mode,product,sku,original,print,orderId,line}=input;
 const bad=(error,status=409)=>reply({error},status);
 const shape={inspect:'',match:' original print product sku',record:' original print product sku',check:' line orderId',freeze:' line orderId'};
 if(!Object.hasOwn(shape,mode)||typeof mode!=='string'||!types.includes(type)||
    !exact(input,('action design mode revision type'+shape[mode]).split(' ').sort().join(' ')))return bad('INPUT',400);
 const suffix=design+'.'+revision+'.'+type;
 const receipt=await read(db,'proof.'+suffix);
 if(!receipt||receipt.design!==design||receipt.revision!==revision||receipt.type!==type||
    receipt.dispatchAllowed!==false||!digest(receipt.plan?.image))return bad('PROOF_REQUIRED');
 const key='match.'+suffix;
 const stored=await read(db,key);
 const base={reviewedAt:receipt.at,route:receipt.route,units:receipt.plan.qty,price:receipt.price,area:receipt.area,
  colour:receipt.colour,size:receipt.size,dispatchAllowed:false};
 if(mode==='inspect')return reply({...base,match:stored?summary(stored):null,holds:receipt.holds});
 const matching=mode==='match'||mode==='record';
 if(matching){
  if(!id(product)||typeof sku!=='string'||!sku.trim()||sku.length>100||!digest(original)||!digest(print))return bad('INPUT',400);
  if(print!==receipt.plan.image)return bad('WRONG_FILE');
  if(stored&&(stored.product!==product||stored.sku!==sku||stored.original!==original||stored.print!==print))
   return bad('MATCH_CONFLICT');
 }else if(!stored||stored.print!==receipt.plan.image||stored.reviewedAt!==receipt.at)return bad('MATCH_REQUIRED');
 const target=matching?{product,sku}:stored;
 const current=await db.prepare('SELECT product_id,sku,price_cents FROM products WHERE product_id=?').bind(target.product).first();
 if(!current||current.product_id!==target.product||current.sku!==target.sku||current.price_cents!==receipt.price)
  return bad('PRODUCT_CHANGED');
 const holds=[...receipt.holds];
 const rights=await read(db,'rights.'+suffix);
 if(rights&&rights.history.at(-1)?.mode!=='approve')holds.push('Artwork rights on hold');
 if(!fresh(receipt.at))holds.push('Cost review expired');
 const policy=await read(db,'capacity.'+type);
 if(receipt.route==='workshop'){
  if((policy?.version??0)!==receipt.capacityRevision||policy&&(!policy.available||policy.units<base.units))
   holds.push('Workshop capacity changed');
 }else{
  const catalog=await read(db,'catalogue.'+receipt.variant);
  if(catalog?.row?.status!=='STAGED'||catalog.row.revision!==receipt.variantRevision||!fresh(catalog.row.observedAt))
   holds.push('Supplier selection changed');
  if(!areaEvidence(catalog,receipt))holds.push('Supplier print area evidence changed or missing');
  holds.push('External production disabled');
 }
 if(matching){
  const entry={...base,design,revision,type,original,print,product,sku,actor,at:Date.now(),
   variant:receipt.variant,variantRevision:receipt.variantRevision,capacityRevision:receipt.capacityRevision};
  if(mode==='record'&&!stored&&!await write(db,key,entry,actor,null))return bad('RECHECK');
  return reply({...base,match:summary(stored||entry),recorded:!!stored||mode==='record',sameFile:original===print,holds});
 }
 if(!id(orderId)||!id(line))return bad('INPUT',400);
 const ref='line.'+orderId+'.'+line;
 const previous=await read(db,ref);
 if(previous&&previous.source!==key)return bad('LINE_CONFLICT');
 const report=await checkNativeOrder(db,{action:'orderCheck',orderId},x=>x);
 if(!report.lines?.some(i=>i.line===line&&i.product===target.product&&i.units===base.units))return bad('LINE_CHANGED');
 const row=await db.prepare('SELECT sku,unit_price_cents FROM order_items WHERE order_id=? AND order_item_id=?').bind(orderId,line).first();
 if(!row||row.sku!==target.sku||row.unit_price_cents!==base.price)return bad('LINE_CHANGED');
 holds.push(...report.holds);
 if(!['paid','preparing'].includes(report.stage))holds.push('Production stage requires reconciliation');
 if(previous&&previous.total!==report.amount)holds.push('Order total changed');
 const result={...base,orderId,line,match:summary(stored),stage:report.stage,holds,
  frozen:!!previous,stockReserved:false,routingApproved:false};
 if(mode==='check'||previous)return reply(result);
 if(holds.length||receipt.status!=='REVIEW_ONLY'||receipt.route!=='workshop')return bad('REVIEW_HOLD');
 const snapshot={...stored,source:key,orderId,line,total:report.amount,stage:report.stage,
  frozenAt:Date.now(),frozenBy:actor,stockReserved:false,routingApproved:false};
 // Recheck changing facts in the same statement as the unique insert.
 const res=await db.prepare(`INSERT INTO app_settings(setting_key,setting_value,is_public,updated_by_user_id,updated_at)
 SELECT ?,?,0,?,CURRENT_TIMESTAMP FROM orders o
 JOIN order_items i ON i.order_id=o.order_id JOIN products p ON p.product_id=i.product_id
 WHERE o.order_id=? AND i.order_item_id=? AND p.product_id=? AND i.sku=? AND p.sku=i.sku
 AND p.price_cents=i.unit_price_cents AND i.unit_price_cents=? AND i.quantity=?
 AND o.total_cents=? AND o.currency='CAD' AND o.payment_status IN ('paid','completed','captured')
 AND o.order_status IN ('paid','processing','preparing')
 AND o.order_status=(SELECT new_status FROM order_status_history WHERE order_id=o.order_id ORDER BY created_at DESC,history_id DESC LIMIT 1)
 AND EXISTS(SELECT 1 FROM app_settings WHERE setting_key=? AND is_public=0 AND setting_value=?)
 AND EXISTS(SELECT 1 FROM app_settings WHERE setting_key=? AND is_public=0 AND setting_value=?)
 AND (SELECT CASE WHEN is_public=0 THEN setting_value ELSE '' END FROM app_settings WHERE setting_key=?) IS ?
 AND (SELECT CASE WHEN is_public=0 THEN setting_value ELSE '' END FROM app_settings WHERE setting_key=?) IS ?
 ON CONFLICT(setting_key) DO NOTHING`).bind(prefix+ref,JSON.stringify(snapshot),actor,orderId,line,target.product,
  target.sku,base.price,base.units,report.amount,prefix+'proof.'+suffix,JSON.stringify(receipt),prefix+key,JSON.stringify(stored),prefix+'capacity.'+type,policy?JSON.stringify(policy):null,prefix+'rights.'+suffix,rights?JSON.stringify(rights):null).run();
 if(res.meta?.changes!==1)return bad('RECHECK');
 return reply({...result,frozen:true});
}

