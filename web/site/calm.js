// Someone who asked their device for less motion gets every picture finished and still.
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
