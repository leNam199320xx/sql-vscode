function refreshData() {
    vscode.postMessage({ command: 'refresh' });
}

/**
 * Chuyển giữa các Result Grid.
 */
function activateResultTab(index) {
    if (!setActiveGridResultSet(index)) {
        return;
    }

    const tabs = document.querySelectorAll('.result-tab');
    const panels = document.querySelectorAll('.result-grid-panel');

    tabs.forEach((tab, tabIndex) => {
        const active = tabIndex === index;

        tab.classList.toggle('active', active);
        tab.setAttribute('aria-selected', String(active));
    });

    panels.forEach((panel, panelIndex) => {
        panel.classList.toggle('active', panelIndex === index);
    });

    // Khôi phục từ khóa lọc riêng của từng Result Grid.
    const activePanel = document.querySelector(
        `.result-grid-panel[data-result-index="${index}"]`
    );

    const searchInput = document.getElementById('searchInput');

    if (searchInput) {
        searchInput.value = activePanel?.dataset.filter || '';
        filterTable();
    }
}
