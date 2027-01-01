import {printAreas} from './pod-areas.mjs';
// Server-side contract for a single merchant. No global fetch fallback or write methods.
// The admin route injects fetch. Tests use a fake transport.
const title = s => typeof s==='string' ? s.normalize('NFC').trim().replace(/\s+/g,' ').toLowerCase() : '';
const id = n => Number.isSafeInteger(n) && n > 0;
const fail = code => { throw new Error(code); };
// Bound decoded provider response bytes before JSON parsing. Content-Length alone is not
// authoritative: transfer encoding and content decoding can change the actual stream length.
async function boundedJson(response,limit){
  const length=response.headers.get('Content-Length');
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>limit)){await response.body?.cancel();fail('INVALID_RESPONSE')}
  if(!response.body)fail('INVALID_RESPONSE');
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true}),parts=[];
  let size=0,chunks=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>limit||++chunks>4096){await reader.cancel();fail('INVALID_RESPONSE')}
      parts.push(decoder.decode(value,{stream:true}));
    }
    parts.push(decoder.decode());
    return JSON.parse(parts.join(''));
  }catch{fail('INVALID_RESPONSE')}finally{reader.releaseLock()}
}
export function printifyReader(env, transport) {
  const token = env?.PRINTIFY_API_TOKEN;
  const raw = String(env?.PRINTIFY_SHOP_ID ?? '');
  const shop = Number(raw);
  const name = title(env?.PRINTIFY_SHOP_NAME);
  if (typeof token !== 'string' || !/^[!-~]+$/.test(token) || (!raw && !name) ||
      (raw && (!id(shop) || String(shop) !== raw)) || typeof transport !== 'function')
    fail('CONFIG_REQUIRED');
  async function read(path) {
    let response;
    try {
      // Manual mode works on the pinned Workers date. Reject every non-200 below.
      response = await transport('https://api.printify.com/v1/'+path,{
        method:'GET', redirect:'manual', signal:AbortSignal.timeout(5000),
        headers:{Authorization:'Bearer '+token,'User-Agent':'DevilnDove/1.0',Accept:'application/json'}
      });
    } catch { fail('TRANSPORT_UNAVAILABLE'); }
    if (response?.status === 429) fail('RATE_LIMITED');
    if ([401,403].includes(response?.status)) fail('ACCESS_DENIED');
    if (response?.status !== 200 || response.redirected) fail('READ_FAILED');
    return boundedJson(response,path==='shops.json'?262144:path==='catalog/blueprints.json'?4194304:2097152);
  }
  return Object.freeze({
    supplier:'printify',
    async verifyShop() {
      const rows = await read('shops.json');
      if (!Array.isArray(rows)) fail('INVALID_RESPONSE');
      const matches = rows.filter(x => raw ? x?.id === shop : title(x?.title) === name);
      if (!raw && matches.length > 1) fail('DUPLICATE_NAME');
      const match = matches[0];
      if (matches.length !== 1 || !id(match.id) || (name && title(match.title) !== name) ||
          rows.some(x => x !== match && x?.id === match.id)) fail('SHOP_MISMATCH');
      if (match.sales_channel !== 'custom_integration') fail(raw ? 'SHOP_MISMATCH' : 'WRONG_CHANNEL');
      return {supplier:'printify',shopId:match.id,dispatchAllowed:false};
    },
    async listChoices(blueprint) {
      if(blueprint!==undefined&&!id(blueprint))fail('INVALID_SELECTION');
      const data=await read(blueprint?'catalog/blueprints/'+blueprint+'/print_providers.json':'catalog/blueprints.json');
      if(!Array.isArray(data)||data.length>10000)fail('INVALID_RESPONSE');
      return data.filter(x=>id(x?.id)&&typeof x.title==='string'&&x.title.trim())
        .map(x=>({id:x.id,title:x.title.slice(0,250)}));
    },
    async canada(blueprint,provider,selected){
      if(!id(blueprint)||!id(provider))fail('INVALID_SELECTION');
      const data=await read('catalog/blueprints/'+blueprint+'/print_providers/'+provider+'/shipping.json');
      if(!Array.isArray(data?.profiles))fail('INVALID_RESPONSE');
      const prices=new Map();
      for(const variant of selected){
        const matches=data.profiles.filter(p=>Array.isArray(p?.countries)&&p.countries.includes('CA')&&
          Array.isArray(p.variant_ids)&&p.variant_ids.includes(variant));
        if(matches.length!==1)continue;
        const {first_item:a,additional_items:b}=matches[0];
        if(![a,b].every(i=>Number.isSafeInteger(i?.cost)&&i.cost>=0&&['CAD','USD'].includes(i.currency))||
          a.currency!==b.currency)continue;
        prices.set(variant,{country:'CA',currency:a.currency,first:a.cost,additional:b.cost});
      }
      return prices;
    },
    async selectedVariants(blueprint,provider,inStock=false) {
      if (!id(blueprint) || !id(provider)) fail('INVALID_SELECTION');
      const data = await read('catalog/blueprints/'+blueprint+'/print_providers/'+provider+'/variants.json'+(inStock?'?show-out-of-stock=0':''));
      if (!Array.isArray(data?.variants)) fail('INVALID_RESPONSE');
      const ids = new Set();
      return data.variants.map(v => {
        if (!id(v?.id) || ids.has(v.id) || typeof v.title !== 'string' ||
            !v.title.trim() || v.title.length > 250) fail('INVALID_VARIANT');
        ids.add(v.id);
        return {supplier:'printify',blueprint,provider,variantId:v.id,title:v.title,areas:printAreas(v.placeholders),approved:false};
      });
    }
  });
}
