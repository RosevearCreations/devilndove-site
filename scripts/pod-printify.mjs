// Server-side contract for a single merchant. No global fetch fallback or write methods.
// The integration harness injects a fake transport. No production binding or HTTP route.
const id = n => Number.isSafeInteger(n) && n > 0;
const fail = code => { throw new Error(code); };
export function printifyReader(env, transport) {
  const token = env?.PRINTIFY_API_TOKEN;
  const shop = Number(env?.PRINTIFY_SHOP_ID);
  if (typeof token !== 'string' || !/^[!-~]+$/.test(token) || !id(shop) ||
      String(shop) !== String(env.PRINTIFY_SHOP_ID) || typeof transport !== 'function')
    fail('CONFIG_REQUIRED');
  async function read(path) {
    let response;
    try {
      response = await transport('https://api.printify.com/v1/'+path,{
        method:'GET', redirect:'error', signal:AbortSignal.timeout(5000),
        headers:{Authorization:'Bearer '+token,'User-Agent':'DevilnDove/1.0',Accept:'application/json'}
      });
    } catch { fail('TRANSPORT_UNAVAILABLE'); }
    if (response?.status === 429) fail('RATE_LIMITED');
    if ([401,403].includes(response?.status)) fail('ACCESS_DENIED');
    if (response?.status !== 200 || response.redirected) fail('READ_FAILED');
    try { return await response.json(); } catch { fail('INVALID_RESPONSE'); }
  }
  return Object.freeze({
    supplier:'printify',
    async verifyShop() {
      const rows = await read('shops.json');
      if (!Array.isArray(rows)) fail('INVALID_RESPONSE');
      const matches = rows.filter(x => x?.id === shop);
      if (matches.length !== 1 || matches[0].sales_channel !== 'custom_integration')
        fail('SHOP_MISMATCH');
      return {supplier:'printify',shopId:shop,dispatchAllowed:false};
    },
    async selectedVariants(blueprint,provider) {
      if (!id(blueprint) || !id(provider)) fail('INVALID_SELECTION');
      const data = await read('catalog/blueprints/'+blueprint+'/print_providers/'+provider+'/variants.json');
      if (!Array.isArray(data?.variants)) fail('INVALID_RESPONSE');
      const ids = new Set();
      return data.variants.map(v => {
        if (!id(v?.id) || ids.has(v.id) || typeof v.title !== 'string' ||
            !v.title.trim() || v.title.length > 250) fail('INVALID_VARIANT');
        ids.add(v.id);
        return {supplier:'printify',blueprint,provider,variantId:v.id,title:v.title,approved:false};
      });
    }
  });
}
