"use client"

import * as React from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { cn } from "cn"

import { Button } from "@/components/ui/button"
import { XIcon } from "lucide-react"

/**
 * Clicar fora da janela não fecha: um clique sem querer perdia o que a pessoa já tinha digitado
 * (ex.: cadastro de colaborador). Fecha pelo X, pelo botão Cancelar ou pela tecla Esc.
 */
function Dialog({ disablePointerDismissal = true, ...props }: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root data-slot="dialog" disablePointerDismissal={disablePointerDismissal} {...props} />
}

function DialogTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

/** Avisa o cabeçalho que ele deve trazer o X (assim o X fica junto do título, que não rola). */
const CloseInHeader = React.createContext(false)

function DialogClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: DialogPrimitive.Backdrop.Props) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 isolate z-50 bg-slate-950/45 duration-200 supports-backdrop-filter:backdrop-blur-[3px] data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
        className
      )}
      {...props}
    />
  )
}

/**
 * Janela do portal. A largura vem do className (ex.: "sm:max-w-2xl" ou "max-w-2xl"); sem largura, usa a média.
 * Antes a base forçava "sm:max-w-sm" e prendia em ~380 px toda janela que pedia "max-w-2xl" sem o "sm:".
 * A janela rola por dentro quando o conteúdo passa da altura da tela, com o rodapé (botões) sempre à vista.
 */
function DialogContent({
  className,
  children,
  showCloseButton = true,
  ...props
}: DialogPrimitive.Popup.Props & {
  showCloseButton?: boolean
}) {
  const hasWidth = typeof className === "string" && /(^|\s)([a-z]+:)?max-w-/.test(className)
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        className={cn(
          "fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] -translate-x-1/2 -translate-y-1/2 flex-col gap-5 overflow-y-auto overscroll-contain rounded-2xl bg-popover p-6 text-sm text-popover-foreground shadow-[0_24px_70px_-16px_rgba(15,23,42,0.45)] ring-1 ring-slate-900/[0.06] duration-200 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-open:slide-in-from-bottom-2 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
          !hasWidth && "sm:max-w-lg",
          // Com cabeçalho, o X vai dentro dele (fixo no topo); sem cabeçalho, fica no canto.
          "[&:has([data-slot=dialog-header])>[data-slot=dialog-close-corner]]:hidden",
          className
        )}
        {...props}
      >
        <CloseInHeader.Provider value={showCloseButton}>{children}</CloseInHeader.Provider>
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close-corner"
            render={
              <Button
                variant="ghost"
                className="absolute top-4 right-4 rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                size="icon-sm"
              />
            }
          >
            <XIcon
            />
            <span className="sr-only">Fechar</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Popup>
    </DialogPortal>
  )
}

/**
 * Cabeçalho fixo no topo da janela, com linha embaixo: o título e o X continuam à vista quando o formulário rola.
 * O recuo negativo (first:) encaixa o cabeçalho na borda de cima quando ele é o primeiro item da janela.
 */
function DialogHeader({ className, children, ...props }: React.ComponentProps<"div">) {
  const withClose = React.useContext(CloseInHeader)
  return (
    <div
      data-slot="dialog-header"
      className={cn(
        "relative flex flex-col gap-1.5 pr-10 first:sticky first:-top-6 first:z-20 first:-mx-6 first:-mt-6 first:rounded-t-2xl first:border-b first:border-slate-200/80 first:bg-popover/95 first:px-6 first:pt-5 first:pb-4 first:pr-14 supports-backdrop-filter:first:backdrop-blur",
        className
      )}
      {...props}
    >
      {children}
      {withClose && (
        <DialogPrimitive.Close
          data-slot="dialog-close"
          render={
            <Button
              variant="ghost"
              className="absolute top-3.5 right-3.5 rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              size="icon-sm"
            />
          }
        >
          <XIcon />
          <span className="sr-only">Fechar</span>
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

/** Bloco de um formulário em janela: título curto, explicação opcional e os campos. */
function DialogSection({ title, hint, className, children, ...props }: Omit<React.ComponentProps<"section">, "title"> & { title: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <section data-slot="dialog-section" className={cn("space-y-3", className)} {...props}>
      <div>
        <h3 className="text-[11px] font-semibold tracking-[0.08em] text-slate-500 uppercase">{title}</h3>
        {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
      </div>
      {children}
    </section>
  )
}

/**
 * Rodapé com os botões, colado na borda de baixo e sempre à vista. O "!" do -mb-6 vence o "space-y-*" dos formulários
 * (que zera a margem de baixo dos filhos e deixava uma faixa branca embaixo do rodapé).
 */
function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "sticky -bottom-6 z-10 -mx-6 !-mb-6 mt-1 flex flex-col-reverse gap-2 rounded-b-2xl border-t border-slate-200/80 bg-slate-50/95 px-6 py-4 supports-backdrop-filter:backdrop-blur sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close render={<Button variant="outline" />}>
          Fechar
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        "text-lg leading-snug font-semibold tracking-tight text-slate-900",
        className
      )}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "text-sm leading-relaxed text-slate-500 *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className
      )}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogSection,
  DialogTitle,
  DialogTrigger,
}
