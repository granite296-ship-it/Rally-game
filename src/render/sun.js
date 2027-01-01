/** Солнце в стекле: яркость блика ограничена, иначе свечение раздувает его в шар на пол-окна. */
export const softSun = (src, top = 'vec3(9., 8.2, 7.)') => src.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\nreflectedLight.directSpecular = min(reflectedLight.directSpecular, ${top});`);
