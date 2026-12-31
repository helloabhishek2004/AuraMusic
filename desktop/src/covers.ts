/** Pictures that did not load, such as those of files without a cover, so they are not asked for again */
export const missing = new Set<string>();

/** One of them turned up after all. */
export const found = (address: string) => missing.delete(address);
