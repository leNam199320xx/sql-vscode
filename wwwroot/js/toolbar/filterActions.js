function filterTable() {
    const input = document.getElementById('searchInput');
    const filter = (input?.value || '').toLowerCase();

    const activePanel = document.querySelector(
        '.result-grid-panel.active'
    );

    if (activePanel) {
        activePanel.dataset.filter = input?.value || '';
    }

    const tbody = activePanel
        ? activePanel.querySelector('tbody')
        : document.getElementById('tableBody');

    if (!tbody) return;

    const rows = tbody.querySelectorAll('tr');

    rows.forEach(tr => {
        const rowText = tr.textContent || tr.innerText || '';

        tr.style.display =
            rowText.toLowerCase().includes(filter)
                ? ''
                : 'none';
    });
}
