// app/components/layout/sidebar/filterMenu.ts

import type { ChildItem, MenuItem } from "./company_sidebaritems";

type Allowed = (url: string) => boolean;

function filterChildren(items: ChildItem[], allowed: Allowed): ChildItem[] {
  return items.flatMap((item) => {
    if (item.children?.length) {
      const children = filterChildren(item.children, allowed);
      if (!children.length && !(item.url && allowed(item.url))) return [];
      return [{ ...item, children }];
    }

    return !item.url || allowed(item.url) ? [item] : [];
  });
}

export function filterMenu(sections: MenuItem[], allowed: Allowed): MenuItem[] {
  return sections.flatMap((section) => {
    const children = filterChildren(section.children ?? [], allowed);

    if (section.children?.length && !children.length) return [];

    return [{ ...section, children }];
  });
}
