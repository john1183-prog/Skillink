// Which built files the service worker keeps on the phone. The public pages' stylesheet is for strangers' browsers, not for the app.
export const NOT_IN_SHELL = new Set(['/sw.js', '/css/public.css']);
// Staff screens are for a handful of people on desktops, never for a student's phone, so they are not kept in the shell (E116).
// They are fetched when a staff session opens one; staff need a connection anyway.
export const STAFF_FILE = /^\/js\/(features|ui)\/staff-[^/]+\.js$/;
export const shellFiles = (files) => files.filter((f) => !NOT_IN_SHELL.has(f) && !STAFF_FILE.test(f));
