// Tells the page script where the extension's files are (the page script can't ask Chrome itself).
document.documentElement.dataset.fllBase = chrome.runtime.getURL('');
