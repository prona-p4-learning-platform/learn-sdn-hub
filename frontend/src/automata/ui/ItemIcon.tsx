// The icon of an item or a building (#224, render/icons.ts), beside or in
// place of its name; where no icon can be drawn, nothing, or what stands in
// for it.

import type { ReactNode } from "react";

import { type IconId, iconUrl } from "../render/icons";

interface ItemIconProps {
  id: IconId;
  pixels: number;
  fallback?: ReactNode;
}

export default function ItemIcon({
  id,
  pixels,
  fallback = null,
}: ItemIconProps): JSX.Element {
  const url = iconUrl(id);
  if (url === null) return <>{fallback}</>;
  return (
    <img
      src={url}
      alt="" // the name is next to it, or the slot's label
      width={pixels}
      height={pixels}
      draggable={false}
      data-icon={id}
      style={{ display: "block", flexShrink: 0, pointerEvents: "none" }}
    />
  );
}
