// Build 743: real headless Chromium local-source acceptance (not Cloudflare production).
// This never authenticates to customer accounts or changes inventory, payments, orders or private media.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = (process.env.DOVLIN_BASE || 'http://127.0.0.1:18743').replace(/\/$/,'');
const browser = await chromium.launch({headless:true,args:['--no-sandbox']});
try {
  for (const [device,width,height] of [['desktop',1440,900],['mobile',390,844]]) {
    const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
    const errors=[],responses=[];
    page.on('pageerror',e=>errors.push(String(e)));
    page.on('response',res=>{if(res.status()>=400 && new URL(res.url()).pathname.startsWith('/dovlin/'))responses.push(res.status()+' '+res.url())});

    let response=await page.goto(base+'/dovlin/',{waitUntil:'networkidle',timeout:45000});
    assert.equal(response.status(),200,device+' Dovlin collection HTTP 200');
    await page.locator('#plush-grid article').first().waitFor({timeout:20000});
    assert.equal(await page.locator('#plush-grid article').count(),24,device+' 24 character personality cards');
    assert.equal(await page.locator('#plush-grid .dov24-story').count(),24,device+' 24 individual backstories');
    assert.equal(await page.locator('#plush-grid .dov24-locks').count(),24,device+' 24 product-colour lock tables');
    assert.equal(await page.locator('#product-grid article').count(),38,device+' 38 workshop concepts');
    assert.equal(await page.locator('#colour-grid figure').count(),20,device+' 20 colour studies');
    const legend=await page.locator('#legend-copy').textContent();
    assert.ok(legend.includes('Long ago, in a little workshop where imagination had no boundaries'),device+' exact original legend begins');
    assert.ok(legend.includes('From all of us at Devil n Dove.'),device+' legend ends');
    assert.ok(await page.locator('.hero-visual img').first().evaluate(img=>img.complete&&img.naturalWidth>0),device+' source WebP loads');
    assert.ok(await page.getByRole('link',{name:/Evidence Gallery/i}).count()>=1,device+' gallery discovery');
    await page.locator('#search').fill('CNC');
    let filtered=await page.locator('#product-grid article').count();
    assert.ok(filtered>0&&filtered<38,device+' workshop search filter');
    await page.locator('#search').fill('');
    assert.equal(await page.locator('#product-grid article').count(),38,device+' workshop filter reset');
    const artwork=page.locator('#plush-grid img[role="button"]').first();
    await artwork.click();
    assert.ok(await page.locator('#dovlinLightbox').evaluate(d=>d.open),device+' modal visible');
    await page.locator('#dovlinNext').click();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Escape');
    assert.ok(!(await page.locator('#dovlinLightbox').evaluate(d=>d.open)),device+' Escape close');
    assert.equal(await page.getByRole('button',{name:/^buy|add to cart|checkout/i}).count(),0,device+' no phantom sale buttons');
    // Build 807: actual local-file restore; invalid files leave the current selection intact.
    await page.locator('#collectorChoices input').first().check();
    assert.equal(await page.locator('#collectorSavePortable').isEnabled(),true);
    await page.locator('#collectorImport').setInputFiles({name:'list.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({schema:'dovlin-concept-list-v1',collection:'dovlin-and-mates',edition_ids:['royal-amethyst']}))});
    await page.waitForFunction(()=>document.getElementById('collectorImportStatus').textContent.includes('restored'));
    assert.equal(await page.locator('#collectorChoices input:checked').count(),1);
    assert.equal(await page.locator('#collectorChoices input:checked').inputValue(),'royal-amethyst');
    await page.locator('#collectorImport').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({schema:'dovlin-concept-list-v1',collection:'dovlin-and-mates',edition_ids:['invented']}))});
    await page.waitForFunction(()=>document.getElementById('collectorImportStatus').textContent.includes('not restored'));
    assert.equal(await page.locator('#collectorChoices input:checked').inputValue(),'royal-amethyst');
    await page.locator('#collectorClear').click();
    assert.equal(await page.locator('#collectorChoices input:checked').count(),0);
    assert.equal(await page.locator('#collectorSavePortable').isDisabled(),true);
    // Decode both layers on every card, including those below the fold.
    const previews=page.locator('#plush-grid .dov24-stage');
    assert.equal(await previews.count(),48,device+' tile and canvas pairs');
    await previews.evaluateAll(async stages=>{
      await Promise.all(stages.flatMap(stage=>Array.from(stage.querySelectorAll('img'),img=>{
        img.loading='eager';
        return img.decode();
      })));
    });
    await page.waitForFunction(()=>document.querySelectorAll('#plush-grid .dov24-stage.ready').length===48);
    assert.ok(await previews.evaluateAll(stages=>stages.every(stage=>{
      const [back,art]=stage.querySelectorAll('img');
      return back.naturalWidth>0 && art.naturalWidth>0 && art.src===stage.closest('article').querySelector('.dov24-art img').src &&
        getComputedStyle(art).visibility==='visible' && art.clientWidth>0 && art.clientHeight>0;
    })),device+' visible named artwork on both backgrounds');
    const xOverflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
    assert.ok(xOverflow<=3,device+' collection horizontal overflow '+xOverflow);
    await page.screenshot({path:'/tmp/dovlin-browser-'+device+'-collection.png',fullPage:true,animations:'disabled'});

    response=await page.goto(base+'/dovlin/gallery/',{waitUntil:'networkidle',timeout:45000});
    assert.equal(response.status(),200,device+' gallery HTTP 200');
    await page.locator('#galleryGrid article').first().waitFor({timeout:20000});
    assert.equal(await page.locator('#galleryGrid article').count(),68,device+' all source-indexed concepts');
    assert.equal(await page.locator('#galleryFailure').isHidden(),true,device+' evidence register loaded');
    assert.ok((await page.locator('#galleryCount').innerText()).includes('68 of 68'),device+' count');
    await page.locator('#conceptType').selectOption('plush_concept');
    assert.equal(await page.locator('#galleryGrid article').count(),10,device+' plush filter');
    await page.locator('#conceptType').selectOption('workshop_concept');
    assert.equal(await page.locator('#galleryGrid article').count(),38,device+' workshop filter');
    await page.locator('#conceptType').selectOption('colour_study');
    assert.equal(await page.locator('#galleryGrid article').count(),20,device+' future colour filter');
    await page.locator('#conceptType').selectOption('all');
    await page.locator('#conceptSearch').fill('Ivory Dove');
    assert.equal(await page.locator('#galleryGrid article').count(),1,device+' text filter');
    await page.locator('#galleryGrid article button').first().click();
    assert.ok(await page.locator('#recordDialog').evaluate(d=>d.open),device+' details accessible');
    assert.match(await page.locator('#detailNote').innerText(),/provisional approximate artwork/i,device+' exact art mismatch honestly labeled');
    assert.match(await page.locator('#detailMetadata').innerText(),/Not yet verified/i,device+' material evidence not invented');
    assert.match(await page.locator('#detailMetadata').innerText(),/Concept only — not for sale/i,device+' no phantom inventory');
    await page.locator('#detailClose').click();
    assert.ok(!(await page.locator('#recordDialog').evaluate(d=>d.open)),device+' details closed');
    await page.locator('#conceptSearch').fill('');
    assert.equal(await page.locator('#galleryGrid article').count(),68,device+' gallery reset');
    assert.ok(await page.locator('.hero img').first().evaluate(img=>img.complete&&img.naturalWidth>0),device+' gallery master image loaded');
    const galleryOverflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
    assert.ok(galleryOverflow<=3,device+' gallery horizontal overflow '+galleryOverflow);
    await page.screenshot({path:'/tmp/dovlin-browser-'+device+'-evidence-gallery.png',fullPage:true,animations:'disabled'});
    assert.deepEqual(responses,[],device+' local assets all loaded without HTTP errors');
    // Exercise the authenticated branch separately, using synthetic image responses only.
    const catalog=JSON.parse(readFileSync(new URL('../dovlin/data/mates_24_product_cards.json',import.meta.url)));
    const assets=catalog.characters.flatMap((mate,i)=>{
      const prefix=String(mate.number).padStart(2,'0')+'_'+mate.id.replaceAll('-','_')+'_';
      return ['Portrait','Key_Fob','Bracelet','Lanyard','MDF_Keychain','White_Sublimation_Tee',
        'Black_DTF_Tee','Tumbler',...(i===0?['Metal_Sign']:[]),...(i===6?['Mug']:[])]
        .map((kind,j)=>({filename:prefix+kind+'.webp',asset_id:100*(i+1)+j}));
    });
    assets.unshift({filename:'03_frost_dove_Portrait.webp',asset_id:1});
    await page.route('**/api/admin/dovlin-readiness-744?*',route=>{
      if(new URL(route.request().url()).searchParams.has('jewellery'))
        return route.fulfill({json:{ok:true,projects:[{project_id:9,assets}]}});
      return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="#fdf6ed"/><circle cx="60" cy="60" r="38" fill="#80335c"/></svg>'});
    });
    await page.goto(base+'/dovlin/',{waitUntil:'networkidle'});
    await page.locator('.dov24-art img,.dov24-stage img+img').evaluateAll(images=>Promise.all(images.map(img=>{
      img.loading='eager';return img.decode();
    })));
    await page.waitForFunction(()=>document.querySelectorAll('.dov24-cutout').length===72);
    const alpha=await page.locator('.dov24-stage img+img').first().evaluate(async img=>{
      const mask=new Image();
      mask.src=getComputedStyle(img).maskImage.slice(5,-2);
      await mask.decode();
      const ctx=document.createElement('canvas').getContext('2d');
      ctx.drawImage(mask,0,0);
      return [0,60].map(n=>ctx.getImageData(n,n,1,1).data[3]);
    });
    assert.deepEqual(alpha,[0,255],device+' private background clear, face opaque');
    assert.equal(await page.locator('.dov24-products[open]').count(),24);
    assert.equal(await page.locator('.dov24-product img').count(),170);
    assert.equal(await page.locator('.dov24-product-missing').count(),23);
    assert.ok(await page.locator('.dov24-card').evaluateAll(cards=>cards.every((card,i)=>{
      const main=card.querySelector('.dov24-art img');
      const layers=[...card.querySelectorAll('.dov24-stage img+img')];
      return Number(new URL(main.src).searchParams.get('mate_asset'))===100*(i+1) &&
        main.dataset.full===main.src && layers.length===2 && layers.every(img=>img.src===main.src) &&
        [...card.querySelectorAll('.dov24-product img')].every(img=>
          Math.floor(Number(new URL(img.src).searchParams.get('mate_asset'))/100)===i+1);
    })),device+' all portraits, proofs and products match the numbered character');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=3));
    assert.deepEqual(errors,[],device+' no uncaught JavaScript errors');
    console.log('BUILD 743 '+device.toUpperCase()+' BROWSER PASS: collection 24+38+20, approved legend, filters, modal and gallery 68, material disclosure, mobile overflow '+galleryOverflow);
    await page.close();
  }
} finally {
  await browser.close();
}
