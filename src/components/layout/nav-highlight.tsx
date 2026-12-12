import { useLayoutEffect, useState } from "react";
import type { CSSProperties, RefObject } from "react";
import { useLocation } from "react-router-dom";
import { cn } from "@/lib/cn";

interface NavHighlightProps {
  // The element holding the links. The highlight moves to whichever link
  // React Router marks as the current page.
  container: RefObject<HTMLElement | null>;
  className?: string;
}

// A pill behind the current section that slides to the next one, instead of
// jumping, when you move between sections.
export function NavHighlight({ container, className }: NavHighlightProps) {
  const location = useLocation();
  const [style, setStyle] = useState<CSSProperties | null>(null);

  useLayoutEffect(() => {
    const box = container.current;
    if (!box) {
      return;
    }
    const place = () => {
      const current = box.querySelector<HTMLElement>('[aria-current="page"]');
      if (!current) {
        setStyle(null);
        return;
      }
      setStyle({
        width: current.offsetWidth,
        height: current.offsetHeight,
        transform: `translate(${current.offsetLeft}px, ${current.offsetTop}px)`,
      });
    };
    place();
    // Sizes change when the window is resized or the fonts finish loading.
    const watcher = new ResizeObserver(place);
    watcher.observe(box);
    return () => watcher.disconnect();
  }, [container, location.pathname]);

  if (!style) {
    return null;
  }
  return <span aria-hidden className={cn("nav-highlight left-0 top-0", className)} style={style} />;
}
