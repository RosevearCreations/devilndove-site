// Build 752 source contract: original-source private retention worklist, no third-party mutations.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {moduleKeyForPath,MODULE_KEYS} from '../functions/api/_lib/appModuleRoutes.js';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const api=read('functions/api/admin/customer-care-retention-ops-752.js');
const html=read('admin/storefront-acceptance/index.html');
const browser=read('public/js/admin-customer-care-sla-751.js');
for(const id of ['a752Workflow','a752Heading','a752Load','a752View','a752Status','a752Summary','a752Rows',
 'a752ReviewForm','a752Kind','a752Task','a752Plan','a752Subject','a752Note','a752Save'])
 assert.ok(html.includes('id="'+id+'"'),id);
assert.ok(html.includes('admin-customer-care-sla-751.js?v=751-752'));
assert.ok(browser.includes('/api/admin/customer-care-retention-ops-752'));
assert.ok(browser.includes("credentials:'same-origin'")&&browser.includes("cache:'no-store'"));
assert.ok(!browser.includes('localStorage')&&!browser.includes('innerHTML'));
const budget=JSON.parse(read('release465-performance-budget.json'));
assert.equal(moduleKeyForPath('/api/admin/customer-care-retention-ops-752'),MODULE_KEYS.STOREFRONT);
for(const phrase of [
 'verifiedAdminFromModule(ctx)',"site.admin.customerjourney.workqueue.v749",
 "site.admin.customerjourney.carecustody.v750","site.admin.customerjourney.provider-sla.v751",
 'SAME_ORIGIN_REQUIRED','INDEPENDENT_CONFIRM_REQUIRED','ORIGINAL_DUE_SCHEDULE_REQUIRED',
 'private, no-store','NO_APPROVED_SCHEDULE','DUE_LEGAL_HOLD',
 'SOURCE','review_ack','review_confirm','legal_hold_at_review','no_external_send:true','no_purge:true'
]) assert.ok(api.includes(phrase),phrase);
assert.ok(!api.includes('api.resend.com')&&!api.includes('DELETE FROM')&&!api.includes('method:\'POST\''));
assert.ok(!api.includes('setInterval(')&&!api.includes('scheduled('),'never create unapproved cron');
assert.equal(budget.budget_reviews.find(x=>x.build==='Update B (766–770, 772)')?.runtime_file_limit_unchanged,1888);
assert.equal(budget.budget_reviews.find(x=>x.build==='761')?.previous_runtime_file_limit,1887);
assert.equal(budget.budget_reviews.find(x=>x.build==='761')?.delta_files,1);
assert.equal(budget.budget_reviews.find(x=>x.build==='751')?.new_limit_bytes,20195000);
assert.equal(budget.budget_reviews.find(x=>x.build==='755')?.new_limit_bytes,20210000);
// Preserve the exact historical Build 761 ceiling and require the measured consolidated release review.
assert.equal(budget.budget_reviews.find(x=>x.build==='761')?.new_limit_bytes,20270000);
const consolidatedBudget=budget.budget_reviews.find(x=>x.build==='Update B (766–770, 772)');
assert.equal(consolidatedBudget?.previous_limit_bytes,20270000);
assert.equal(consolidatedBudget?.delta_bytes,12000);
assert.equal(consolidatedBudget?.measured_source_gate_run,46548276327);
assert.equal(consolidatedBudget?.runtime_file_limit_unchanged,1888);
assert.equal(consolidatedBudget?.independent_ci_measurement_required,true);
assert.equal(consolidatedBudget?.new_limit_bytes,20282000);
const customerBudget=budget.budget_reviews.find(x=>x.build==='Update C (764, 765, 771, 773)');
assert.equal(customerBudget?.previous_limit_bytes,consolidatedBudget.new_limit_bytes);
assert.equal(customerBudget?.previous_runtime_file_limit,consolidatedBudget.runtime_file_limit_unchanged);
assert.equal(customerBudget?.measured_source_gate_run,46739507766);
assert.equal(customerBudget?.delta_bytes,15000);
assert.equal(customerBudget?.delta_files,2);
assert.equal(customerBudget?.new_limit_bytes,20297000);
assert.equal(customerBudget?.new_runtime_file_limit,1890);
assert.equal(customerBudget?.independent_ci_measurement_required,true);
const workshopBudget=budget.budget_reviews.find(x=>x.build==='774');
assert.equal(workshopBudget?.previous_limit_bytes,customerBudget.new_limit_bytes);
assert.equal(workshopBudget?.measured_source_gate_run,46771100084);
assert.equal(workshopBudget?.measured_runtime_source_bytes,20296460);
assert.equal(workshopBudget?.measured_additional_bytes,10176);
assert.equal(workshopBudget?.new_limit_bytes,20307000);
assert.equal(workshopBudget?.runtime_file_limit_unchanged,1890);
assert.equal(workshopBudget?.independent_ci_measurement_required,true);
const creationBudget=budget.budget_reviews.find(x=>x.build==='775');
assert.equal(creationBudget?.previous_limit_bytes,workshopBudget.new_limit_bytes);
assert.equal(creationBudget?.measured_source_gate_run,46913318070);
assert.equal(creationBudget?.measured_runtime_source_bytes,20306636);
assert.equal(creationBudget?.measured_additional_bytes,3216);
assert.equal(creationBudget?.new_limit_bytes,20310000);
assert.equal(creationBudget?.runtime_file_limit_unchanged,1890);
assert.equal(creationBudget?.independent_ci_measurement_required,true);
const evidenceBudget=budget.budget_reviews.find(x=>x.build==='776');
assert.equal(evidenceBudget?.previous_limit_bytes,creationBudget.new_limit_bytes);
assert.equal(evidenceBudget?.measured_source_gate_run,46967897785);
assert.equal(evidenceBudget?.measured_runtime_source_bytes,20309852);
assert.equal(evidenceBudget?.measured_additional_bytes,5985);
assert.equal(evidenceBudget?.new_limit_bytes,20316000);
assert.equal(evidenceBudget?.runtime_file_limit_unchanged,1890);
assert.equal(evidenceBudget?.independent_ci_measurement_required,true);
const costingBudget=budget.budget_reviews.find(x=>x.build==='780');
assert.equal(costingBudget?.previous_limit_bytes,evidenceBudget.new_limit_bytes);
assert.equal(costingBudget?.measured_source_gate_run,47139729145);
assert.equal(costingBudget?.measured_additional_bytes,1631);
assert.equal(costingBudget?.independent_ci_measurement_required,true);
assert.equal(costingBudget?.new_limit_bytes,20318000);
const readinessBudget=budget.budget_reviews.find(x=>x.build==='781');
assert.equal(readinessBudget?.previous_limit_bytes,costingBudget.new_limit_bytes);
assert.equal(readinessBudget?.measured_source_gate_run,47269496205);
assert.equal(readinessBudget?.measured_additional_bytes,3029);
assert.equal(readinessBudget?.independent_ci_measurement_required,true);
assert.equal(readinessBudget?.new_limit_bytes,20321000);
const forecastBudget=budget.budget_reviews.find(x=>x.build==='782');
assert.equal(forecastBudget?.previous_limit_bytes,readinessBudget.new_limit_bytes);
assert.equal(forecastBudget?.measured_source_gate_run,47371244176);
assert.equal(forecastBudget?.measured_additional_bytes,4441);
assert.equal(forecastBudget?.independent_ci_measurement_required,true);
assert.equal(forecastBudget?.new_limit_bytes,20326000);
const traceBudget=budget.budget_reviews.find(x=>x.build==='783');
assert.equal(traceBudget?.previous_limit_bytes,forecastBudget.new_limit_bytes);
assert.equal(traceBudget?.measured_source_gate_run,47475465884);
assert.equal(traceBudget?.measured_additional_bytes,7034);
assert.equal(traceBudget?.independent_ci_measurement_required,true);
assert.equal(traceBudget?.new_limit_bytes,20333000);
assert.equal(budget.limits.max_runtime_source_bytes,traceBudget.new_limit_bytes);
assert.equal(budget.limits.max_runtime_source_files,customerBudget.new_runtime_file_limit);
assert.equal(budget.budget_reviews.find(x=>x.build==='761')?.previous_limit_bytes,20245000);
assert.equal(budget.budget_reviews.find(x=>x.build==='761')?.delta_bytes,25000);
assert.equal(budget.budget_reviews.find(x=>x.build==='759')?.previous_limit_bytes,20235000);
assert.equal(budget.budget_reviews.find(x=>x.build==='759')?.new_limit_bytes,20245000);
assert.equal(budget.budget_reviews.find(x=>x.build==='759')?.runtime_file_limit_unchanged,1887);
assert.equal(budget.budget_reviews.find(x=>x.build==='756')?.delta_bytes,25000);
assert.equal(budget.budget_reviews.find(x=>x.build==='755')?.delta_bytes,15000);
assert.equal(budget.budget_reviews.find(x=>x.build==='752')?.delta_files,1);
assert.equal(budget.budget_reviews.find(x=>x.build==='751')?.new_file_limit,1886);
console.log('BUILD752 SOURCE PASS: Admin-only original D1 due queue, independent review, no external send or purge.');
