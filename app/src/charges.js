// A charge stores its line total in `cost`; quantity and unit price are optional detail.
const cents = value => Math.round(Number(value || 0) * 100);
export const discountOf = order => Math.max(0, cents(order.service?.discount)) / 100;
export function orderTotal(order) {
    const charges = (order.components_changed || []).reduce((sum, item) => sum + cents(item.cost), 0);
    return Math.max(0, charges - cents(discountOf(order))) / 100;
}
