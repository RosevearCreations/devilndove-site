import assert from 'node:assert/strict';
import { firefox, chromium } from 'playwright';
import {resolve} from 'node:path';
for(const engine of [firefox,chromium]){
 const browser=await engine.launch({headless:true});
 try{
 const page=await browser.newPage();
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.setContent('<main id="siteInventoryAdminMount"><form id="siteInventoryForm"><div><label for="siteInventoryParentStation">Station</label><select id="siteInventoryParentStation"><option value="">None</option><option value="1" selected>Bench</option><option value="2">Laser</option></select></div><select id="siteInventoryWorkstationRole"><option value="associated">Associated</option></select><div><label for="siteInventoryUsageUnitsPerStock">Units</label><input id="siteInventoryUsageUnitsPerStock" value="1000"></div><input id="siteInventoryOnHand" value="2"><label for="fixtureWebhook">Webhook URL</label><input id="fixtureWebhook"></form><div id="rows"></div></main>');
 await page.evaluate(()=>{const row=document.createElement('div');row.dataset.inventoryRow='1';row.innerHTML='<label>Station<select data-field="workstation_site_item_inventory_id"><option value="">None</option><option value="1">Bench</option><option value="2">Laser</option></select></label><select data-field="workstation_role"><option value="associated">Associated</option></select><button data-load-form-id="1" data-item=\'{"workstation_site_item_inventory_ids":[1]}\'>Edit</button>';document.getElementById('rows').append(row);});
 for(const script of ['admin-site-item-inventory-multistation.js','admin-inventory-base-unit-usability.js','admin-external-help.js'])await page.addScriptTag({path:resolve('public/js',script)});
 await page.locator('#siteInventoryParentStations input').first().waitFor();
 await page.locator('#siteInventoryBaseUnitSummary').waitFor();
 await page.waitForTimeout(250);
 await page.evaluate(()=>{window.changeCount=0;window.testObserver=new MutationObserver(r=>window.changeCount+=r.length);window.testObserver.observe(document.getElementById('siteInventoryAdminMount'),{subtree:true,childList:true,characterData:true,attributes:true});});
 await page.waitForTimeout(600);
 assert.ok(await page.evaluate(()=>window.changeCount)<10,'idle mutation feedback did not settle');
 await page.locator('#siteInventoryParentStations input[value="1"]').uncheck();
 await page.locator('#siteInventoryOnHand').fill('3');
 await page.waitForTimeout(200);
 assert.equal(await page.locator('#siteInventoryParentStations input:checked').count(),0,'cleared selection restored');
 assert.match(await page.locator('#siteInventoryBaseUnitSummary').innerText(),/3,?000/);
 await page.evaluate(()=>{const wrap=document.createElement('div');wrap.innerHTML='<label for="newWebhook">Webhook URL</label><input id="newWebhook">';document.getElementById('rows').append(wrap);});
 await page.locator('label[for="newWebhook"] .dd-help-trigger').waitFor();
 assert.deepEqual(errors,[]);
 console.log(engine.name(),'actual three scripts: idle mutation settles; clearing selection, base-unit edit, dynamically added field help PASS');
 }finally{await browser.close();}
}
