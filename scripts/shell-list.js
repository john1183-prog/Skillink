// Which built files the service worker keeps on the phone. The public pages' stylesheet is for strangers' browsers, not for the app.
export const NOT_IN_SHELL = new Set(['/sw.js', '/css/public.css']);
export const shellFiles = (files) => files.filter((f) => !NOT_IN_SHELL.has(f));
