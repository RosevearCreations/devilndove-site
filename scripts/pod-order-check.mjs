import {checkoutLines} from '../functions/api/_lib/checkoutLines.js';
import {normalizeFulfillmentStage} from '../functions/api/_lib/orderFulfillmentWorkflow.js';

// Reconcile only. No addresses, notes, product artwork or provider references.
export async function checkNativeOrder(db,input,reply){
 const id=input.orderId;
 if(!Number.isSafeInteger(id)||id<=0||Object.keys(input).length!==2)return reply({error:'ORDER_ID'},400);
 const order=await db.prepare(`SELECT order_id,order_status,payment_status,currency,subtotal_cents,
  shipping_cents,tax_cents,COALESCE(discount_cents,0) AS discount_cents,total_cents,
  (SELECT new_status FROM order_status_history h WHERE h.order_id=o.order_id
   ORDER BY h.created_at DESC,h.history_id DESC LIMIT 1) AS latest_history_status
  FROM orders o WHERE o.order_id=?`).bind(id).first();
 if(!order||order.order_id!==id)return reply({error:'NO_ORDER'},404);
 const {results:items}=await db.prepare(`SELECT order_item_id,product_id,unit_price_cents,quantity,line_subtotal_cents
  FROM order_items WHERE order_id=? ORDER BY order_item_id LIMIT 101`).bind(id).all();
 if(!items.length||items.length>100)return reply({error:'CHECK_IN_ORDERS'},409);
 const stage=normalizeFulfillmentStage(order);
 const holds=[];
 if(order.currency!=='CAD')holds.push('Check currency in Orders');
 if(!checkoutLines(order,items)||items.some(i=>i.quantity*i.unit_price_cents!==i.line_subtotal_cents))
  holds.push('Check order balance and line amounts');
 if(!['paid','captured','completed'].includes(order.payment_status))holds.push('Confirm payment or refund status');
 if(!['paid','preparing','making','packing','evidence','ready'].includes(stage))holds.push('Review order stage');
 if(!order.latest_history_status||order.latest_history_status!==order.order_status)holds.push('Review status history');
 const lines=items.map(i=>({line:i.order_item_id,product:i.product_id,units:i.quantity}));
 if(lines.some(i=>!Number.isSafeInteger(i.product)||i.product<1))holds.push('Product reference missing');
 return reply({stage,lines,holds,amount:order.currency==='CAD'&&Number.isSafeInteger(order.total_cents)?order.total_cents:null,
  routingApproved:false,stockReserved:false});
}
