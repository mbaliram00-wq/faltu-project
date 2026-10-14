/** ₹1 = 100 paisa. Shows paise only when non-zero; never rounds money away. */
export function formatPaisa(paisa) {
    const sign = paisa < 0 ? '-' : '';
    const abs = Math.abs(Math.round(paisa));
    const rupees = Math.floor(abs / 100);
    const paise = abs % 100;
    return paise === 0 ? `${sign}₹${rupees}` : `${sign}₹${rupees}.${String(paise).padStart(2, '0')}`;
}
export function earningsRows(p) {
    if (!p)
        return [];
    return [
        { label: 'This week (gross)', value: formatPaisa(p.currentWeek.grossPaisa) },
        { label: 'This week (net)', value: formatPaisa(p.currentWeek.netPaisa) },
        { label: 'Deliveries', value: String(p.currentWeek.orderCount) },
        { label: 'Pending payout', value: formatPaisa(p.pendingPayouts) },
        {
            label: 'Last settled',
            value: p.lastSettledWeek
                ? `${p.lastSettledWeek.week} · ${formatPaisa(p.lastSettledWeek.netPaisa)}`
                : '—',
        },
    ];
}
export function hasEarnings(p) {
    if (!p)
        return false;
    return p.currentWeek.orderCount > 0 || p.currentWeek.grossPaisa > 0 || p.pendingPayouts > 0;
}
//# sourceMappingURL=earnings.js.map