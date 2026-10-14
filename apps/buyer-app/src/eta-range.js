export function etaRangeLabel(eta) {
    const { etaMin, etaMax } = eta;
    if (etaMin == null && etaMax == null)
        return '—';
    if (etaMin != null && etaMax != null) {
        if (etaMin > etaMax)
            throw new Error(`etaMin ${etaMin} > etaMax ${etaMax}`);
        return etaMin === etaMax ? `${etaMin} min` : `${etaMin}–${etaMax} min`;
    }
    return `${(etaMin ?? etaMax)} min`;
}
//# sourceMappingURL=eta-range.js.map