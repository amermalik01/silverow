// app/components/layout/sidebar/filterMenu.ts

import type { ChildItem, MenuItem } from "./company_sidebaritems";

type Allowed = (url: string) => boolean;

/** Who is looking at the menu. */
type Viewer = { allowed: Allowed; isEmployee: boolean };

function filterChildren(items: ChildItem[], viewer: Viewer): ChildItem[] {
  const { allowed, isEmployee } = viewer;

  return items.flatMap((item) => {
    if (item.employeesOnly && !isEmployee) return [];

    if (item.children?.length) {
      const children = filterChildren(item.children, viewer);
      if (!children.length && !(item.url && allowed(item.url))) return [];
      return [{ ...item, children }];
    }

    return !item.url || allowed(item.url) ? [item] : [];
  });
}

export function filterMenu(sections: MenuItem[], viewer: Viewer): MenuItem[] {
  return sections.flatMap((section) => {
    const children = filterChildren(section.children ?? [], viewer);

    if (section.children?.length && !children.length) return [];

    return [{ ...section, children }];
  });
}

// function filterChildren(items: ChildItem[], allowed: Allowed): ChildItem[] {
//   return items.flatMap((item) => {
//     if (item.children?.length) {
//       const children = filterChildren(item.children, allowed);
//       if (!children.length && !(item.url && allowed(item.url))) return [];
//       return [{ ...item, children }];
//     }

//     return !item.url || allowed(item.url) ? [item] : [];
//   });
// }

// export function filterMenu(sections: MenuItem[], allowed: Allowed): MenuItem[] {
//   return sections.flatMap((section) => {
//     const children = filterChildren(section.children ?? [], allowed);

//     if (section.children?.length && !children.length) return [];

//     return [{ ...section, children }];
//   });
// }
