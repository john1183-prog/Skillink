// Comment lines are for whoever reads the source; a phone should not pay to download them (E134). Only lines that are
// nothing but a // comment go. test/strip.test.js fails if such a line ever sits inside a multi-line template string.
export const COMMENT_LINE = /^[ \t]*\/\/.*\n/gm;
export const strip = (text) => text.replace(COMMENT_LINE, '');
