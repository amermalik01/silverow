"use client"

import * as React from "react"
import * as TooltipPrimitive from "@radix-ui/react-tooltip"

import { cn } from "@/lib/utils"

type HintProps = {
  /** Text shown on hover/focus. Nothing is wrapped when empty. */
  label?: React.ReactNode
  children: React.ReactNode
  side?: React.ComponentProps<typeof TooltipPrimitive.Content>["side"]
  align?: React.ComponentProps<typeof TooltipPrimitive.Content>["align"]
  delayDuration?: number
  /** Show the little pointer under the bubble. On by default. */
  arrow?: boolean
  className?: string
}

/**
 * App-wide tooltip with an arrow. Use instead of the `title` attribute:
 *   <Hint label="Delete"><button aria-label="Delete">…</button></Hint>
 *   <Hint label="Saved" arrow={false}>…</Hint>   (no pointer)
 * The child must accept a ref (a DOM element or forwardRef component).
 */
function Hint({
  label,
  children,
  side = "top",
  align = "center",
  delayDuration = 150,
  arrow = true,
  className,
}: HintProps) {
  if (label === undefined || label === null || label === "") return <>{children}</>

  return (
    <TooltipPrimitive.Provider delayDuration={delayDuration}>
      <TooltipPrimitive.Root>
        <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            side={side}
            align={align}
            sideOffset={arrow ? 6 : 4}
            collisionPadding={8}
            className={cn(
              "z-[9999] max-w-xs rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-medium leading-snug text-white shadow-lg animate-in fade-in-0 zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 dark:bg-slate-700",
              className
            )}
          >
            {label}
            {arrow && (
              <TooltipPrimitive.Arrow width={10} height={5} className="fill-slate-900 dark:fill-slate-700" />
            )}
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  )
}

export { Hint }
export type { HintProps }
