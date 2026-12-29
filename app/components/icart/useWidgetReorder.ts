import { useEffect, useRef, type PointerEvent } from "react";
import { flushSync } from "react-dom";

interface WidgetRow {
  element: HTMLElement;
  top: number;
  height: number;
}

interface WidgetDrag {
  handle: HTMLButtonElement;
  pointerId: number;
  list: HTMLElement;
  scrollPane: HTMLElement | null;
  rows: WidgetRow[];
  source: number;
  target: number;
  startY: number;
  pointerY: number;
  listTop: number;
  gap: number;
  started: boolean;
  frame: number;
}

function clearDrag(drag: WidgetDrag) {
  cancelAnimationFrame(drag.frame);
  delete drag.list.dataset.sorting;
  delete drag.rows[drag.source].element.dataset.dragging;
  for (const { element } of drag.rows) element.style.removeProperty("--widget-offset");
  if (drag.handle.hasPointerCapture(drag.pointerId)) drag.handle.releasePointerCapture(drag.pointerId);
}

export function useWidgetReorder<T extends string>(order: T[], onMove: (source: T, target: T, after: boolean) => void) {
  const activeDrag = useRef<WidgetDrag>();

  useEffect(() => () => {
    const drag = activeDrag.current;
    activeDrag.current = undefined;
    if (drag) clearDrag(drag);
  }, []);

  function paintDrag(drag: WidgetDrag) {
    const offset = drag.pointerY - drag.startY - (drag.list.getBoundingClientRect().top - drag.listTop);
    const sourceRow = drag.rows[drag.source];
    const draggedCenter = sourceRow.top + sourceRow.height / 2 + offset;
    const target = drag.rows.reduce((index, row, rowIndex) => {
      const rowCenter = row.top + row.height / 2;
      if (rowIndex < drag.source && draggedCenter < rowCenter) return Math.min(index, rowIndex);
      if (rowIndex > drag.source && draggedCenter > rowCenter) return Math.max(index, rowIndex);
      return index;
    }, drag.source);
    drag.target = target;
    const step = sourceRow.height + drag.gap;

    for (const [index, { element }] of drag.rows.entries()) {
      const shiftUp = drag.source < index && index <= target;
      const shiftDown = target <= index && index < drag.source;
      element.style.setProperty("--widget-offset", `${index === drag.source ? offset : shiftUp ? -step : shiftDown ? step : 0}px`);
    }
  }

  function frame(drag: WidgetDrag) {
    const paneBounds = drag.scrollPane?.getBoundingClientRect();
    const top = paneBounds?.top ?? 0;
    const bottom = paneBounds?.bottom ?? window.innerHeight;
    const edge = 48;
    const speed = drag.pointerY < top + edge
      ? -Math.min(14, (top + edge - drag.pointerY) / 4)
      : Math.min(14, Math.max(0, (drag.pointerY - bottom + edge) / 4));
    if (speed) {
      if (drag.scrollPane) drag.scrollPane.scrollTop += speed;
      else window.scrollBy({ top: speed, behavior: "instant" });
    }
    paintDrag(drag);
    drag.frame = requestAnimationFrame(() => frame(drag));
  }

  function start(event: PointerEvent<HTMLButtonElement>, type: T) {
    const handle = event.currentTarget;
    const list = handle.closest<HTMLElement>(".cartzen-editor-widget-list");
    if (!list || activeDrag.current || event.button !== 0 || !event.isPrimary || order.length < 2) return;
    const source = order.indexOf(type);
    const elements = Array.from(list.querySelectorAll<HTMLElement>(":scope > [data-movable]"));
    if (source < 0 || elements.length !== order.length) return;
    event.preventDefault();
    handle.focus({ preventScroll: true });
    handle.setPointerCapture(event.pointerId);

    const listTop = list.getBoundingClientRect().top;
    const pane = list.closest<HTMLElement>(".cartzen-editor-settings-pane");
    const rows = elements.map((element) => {
      for (const animation of element.getAnimations()) {
        if (animation.id === "cartzen-widget-settle") animation.cancel();
      }
      const { top, height } = element.getBoundingClientRect();
      return { element, top: top - listTop, height };
    });

    activeDrag.current = {
      handle, pointerId: event.pointerId, list,
      scrollPane: pane && pane.scrollHeight > pane.clientHeight ? pane : null,
      rows, source, target: source, startY: event.clientY, pointerY: event.clientY, listTop,
      gap: rows[1].top - rows[0].top - rows[0].height,
      started: false, frame: 0,
    };
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const drag = activeDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.pointerY = event.clientY;
    if (drag.started || Math.abs(drag.pointerY - drag.startY) < 4) return;
    drag.started = true;
    drag.list.dataset.sorting = "true";
    drag.rows[drag.source].element.dataset.dragging = "true";
    drag.frame = requestAnimationFrame(() => frame(drag));
  }

  function finish(commit: boolean, pointerId?: number, pointerY?: number) {
    const drag = activeDrag.current;
    if (!drag || (pointerId !== undefined && drag.pointerId !== pointerId)) return;
    activeDrag.current = undefined;
    if (!drag.started) {
      clearDrag(drag);
      return;
    }

    if (pointerY !== undefined) drag.pointerY = pointerY;
    paintDrag(drag);
    const initialTops = drag.rows.map(({ element }) => element.getBoundingClientRect().top);
    clearDrag(drag);
    if (commit && drag.target !== drag.source) {
      flushSync(() => onMove(order[drag.source], order[drag.target], drag.target > drag.source));
      drag.handle.focus({ preventScroll: true });
    }

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const [index, { element }] of drag.rows.entries()) {
      const offset = initialTops[index] - element.getBoundingClientRect().top;
      if (Math.abs(offset) < 1) continue;
      const animation = element.animate(
        [{ translate: `0 ${offset}px` }, { translate: "0 0" }],
        { duration: 200, easing: "cubic-bezier(0.2, 0.75, 0.25, 1)" },
      );
      animation.id = "cartzen-widget-settle";
    }
  }

  return { start, move, finish };
}
