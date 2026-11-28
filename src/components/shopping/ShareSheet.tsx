"use client";

// Curseurs nexxia-design (spec listes, UI) : VARIANCE 3 · MOTION 3 · DENSITY 6.
// Feuille « Partager » des Courses (spec : lien permanent et réaffichable, QR, Copier, partage natif,
// Régénérer, Révoquer). Même coque que les autres feuilles (`ListSheet` : tiroir bas sur mobile, opaque,
// Échap, focus piégé), même geste d'écriture que `ClearCheckedButton` (`settleAction`, transition, échec :
// « Pas enregistré, réessaie. »). Pas d'animation propre : aucune bibliothèque d'animation ici.
// À l'ouverture, l'état est relu au serveur (`loadShoppingShare` : lien réaffiché, caché ou absent) ; à la
// fermeture, il est oublié : le jeton ne survit pas à la feuille. Le jeton n'existe que dans le texte du lien
// (`<p>`, jamais un champ ni un attribut) et dans la valeur copiée ou partagée.
// Régénérer et Révoquer : confirmation dans la feuille (le corps est remplacé), Échap revient à la feuille.
import { Share2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, useTransition } from "react";

import {
  createShoppingShareLink,
  loadShoppingShare,
  regenerateShoppingShareLink,
  revokeShoppingShareLink,
  type ShareActionResult,
  type ShareView,
} from "@/app/(app)/lists/shopping/share-actions";
import { settleAction } from "@/lib/settle-action";
import { cn } from "@/lib/utils";

import { ListSheet } from "./ListSheet";
import { SavingStatus } from "./SavingStatus";

type Phase = "loading" | "ready" | "loadFailed";
type Confirm = "regenerate" | "revoke";
type Notice = "copied" | "copyFailed" | "sendFailed";

const SECONDARY_BUTTON =
  "flex min-h-11 cursor-pointer items-center justify-center rounded-full border border-border bg-secondary px-5 text-body font-semibold text-secondary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60";
const PRIMARY_BUTTON =
  "flex min-h-11 cursor-pointer items-center justify-center rounded-full bg-primary px-5 text-body font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60";

export function ShareSheet() {
  const t = useTranslations("shopping");
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>("loading");
  const [view, setView] = useState<ShareView | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [writeFailed, setWriteFailed] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pending, startTransition] = useTransition();
  // Une lecture périmée (feuille fermée ou relancée entre-temps) ne remplace jamais l'état courant.
  const loadId = useRef(0);
  // Focus : la confirmation remplace le corps de la feuille, le bouton d'origine est démonté. « Annuler » prend
  // le focus à l'arrivée, et le bouton d'origine (Régénérer ou Révoquer, remonté) le reprend au retour.
  const cancelRef = useRef<HTMLButtonElement>(null);
  const regenerateRef = useRef<HTMLButtonElement>(null);
  const revokeRef = useRef<HTMLButtonElement>(null);
  const lastConfirm = useRef<"regenerate" | "revoke" | null>(null);

  async function load() {
    const id = ++loadId.current;
    setPhase("loading");
    const outcome = await settleAction(() => loadShoppingShare());
    if (id !== loadId.current) return;
    if (outcome.ok && outcome.value.ok) {
      setView(outcome.value.view);
      setPhase("ready");
    } else setPhase("loadFailed");
  }

  useEffect(() => {
    if (confirm !== null) {
      lastConfirm.current = confirm;
      cancelRef.current?.focus();
    } else if (lastConfirm.current !== null) {
      (lastConfirm.current === "regenerate"
        ? regenerateRef
        : revokeRef
      ).current?.focus();
      lastConfirm.current = null;
    }
  }, [confirm]);

  function show() {
    setView(null);
    setConfirm(null);
    setWriteFailed(false);
    setNotice(null);
    setOpen(true);
    void load();
  }

  function onOpenChange(next: boolean) {
    if (next) return;
    // Échap ou voile pendant une confirmation : retour à la feuille, pas de fermeture.
    if (confirm !== null) {
      if (!pending) setConfirm(null);
      return;
    }
    if (pending) return;
    loadId.current++;
    setOpen(false);
    setView(null);
  }

  function run(call: () => Promise<ShareActionResult>) {
    if (pending) return;
    setWriteFailed(false);
    startTransition(async () => {
      const outcome = await settleAction(call);
      // Après un `await`, une mise à jour sort de la transition : remise dedans (gotchas).
      startTransition(() => {
        if (outcome.ok && outcome.value.ok) {
          setView(outcome.value.view);
          setConfirm(null);
          setNotice(null);
        } else setWriteFailed(true);
      });
    });
  }

  async function copy(url: string) {
    setNotice(null);
    if (typeof navigator.clipboard?.writeText !== "function") {
      setNotice("copyFailed");
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setNotice("copied");
    } catch {
      // Refus du navigateur (permission, page sans focus) : le lien reste sélectionnable à la main.
      setNotice("copyFailed");
    }
  }

  async function send(url: string) {
    setNotice(null);
    try {
      await navigator.share({ url, title: t("title") });
    } catch (error) {
      // Fermer la feuille de partage du téléphone n'est pas une erreur.
      if (!(error instanceof DOMException && error.name === "AbortError"))
        setNotice("sendFailed");
    }
  }

  const title = confirm ? t(`share.${confirm}Title`) : t("share.title");
  const description = confirm
    ? t(`share.${confirm}Description`)
    : phase === "ready" && view?.state === "none"
      ? t("share.description")
      : undefined;

  return (
    <>
      <button
        type="button"
        onClick={show}
        className="ml-auto flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-secondary px-3.5 text-small font-semibold text-secondary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <Share2
          aria-hidden="true"
          className="size-4 shrink-0"
          strokeWidth={2}
        />
        {t("share.trigger")}
      </button>
      <ListSheet
        open={open}
        onOpenChange={onOpenChange}
        title={title}
        description={description}
      >
        {confirm ? (
          <div className="flex flex-col gap-3">
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={pending}
                ref={cancelRef}
                onClick={() => setConfirm(null)}
                className={SECONDARY_BUTTON}
              >
                {t("share.cancel")}
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  run(
                    confirm === "regenerate"
                      ? () => regenerateShoppingShareLink()
                      : () => revokeShoppingShareLink(),
                  )
                }
                className="min-h-11 cursor-pointer rounded-full bg-destructive px-5 text-body font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60"
              >
                {t(`share.${confirm}`)}
              </button>
            </div>
          </div>
        ) : phase === "loading" ? (
          <p role="status" className="text-body text-muted-foreground">
            {t("share.loading")}
          </p>
        ) : phase === "loadFailed" ? (
          <div className="flex flex-col items-start gap-3">
            <p role="alert" className="text-small font-medium text-destructive">
              {t("share.loadFailed")}
            </p>
            <button
              type="button"
              onClick={() => void load()}
              className={SECONDARY_BUTTON}
            >
              {t("share.retry")}
            </button>
          </div>
        ) : view?.state === "none" ? (
          <div className="flex flex-col gap-3">
            <button
              type="button"
              disabled={pending}
              onClick={() => run(() => createShoppingShareLink())}
              className={PRIMARY_BUTTON}
            >
              {t("share.create")}
            </button>
          </div>
        ) : view ? (
          <div className="flex flex-col gap-3" aria-busy={pending}>
            {view.state === "link" ? (
              <>
                <div className="flex justify-center">
                  {/* Image `data:` (QR en SVG, composé côté serveur) : next/image n'apporte rien ici. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={view.qr}
                    alt={t("share.qrAlt")}
                    className="size-44 rounded-md"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-small font-medium text-muted-foreground">
                    {t("share.linkLabel")}
                  </span>
                  <p className="select-all break-all rounded-md bg-pill-track px-3.5 py-2.5 text-body text-foreground">
                    {view.url}
                  </p>
                </div>
                {!view.revealable && (
                  <p className="text-small text-foreground">
                    {t("share.shownOnce")}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void copy(view.url)}
                    className={PRIMARY_BUTTON}
                  >
                    {t("share.copy")}
                  </button>
                  {typeof navigator !== "undefined" &&
                    typeof navigator.share === "function" && (
                      <button
                        type="button"
                        onClick={() => void send(view.url)}
                        className={SECONDARY_BUTTON}
                      >
                        {t("share.send")}
                      </button>
                    )}
                </div>
                <p
                  aria-live="polite"
                  className="min-h-5 text-small text-foreground"
                >
                  {notice === "copied" ? t("share.copied") : null}
                </p>
                {(notice === "copyFailed" || notice === "sendFailed") && (
                  <p
                    role="alert"
                    className="text-small font-medium text-destructive"
                  >
                    {t(`share.${notice}`)}
                  </p>
                )}
              </>
            ) : (
              <p className="text-body text-foreground">{t("share.hidden")}</p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  setWriteFailed(false);
                  setConfirm("regenerate");
                }}
                ref={regenerateRef}
                className={SECONDARY_BUTTON}
              >
                {t("share.regenerate")}
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  setWriteFailed(false);
                  setConfirm("revoke");
                }}
                ref={revokeRef}
                className={cn(SECONDARY_BUTTON, "text-destructive")}
              >
                {t("share.revoke")}
              </button>
            </div>
          </div>
        ) : null}
        <SavingStatus pending={pending} className="block min-h-5" />
        {writeFailed && (
          <p role="alert" className="text-small font-medium text-destructive">
            {t("list.notSaved")}
          </p>
        )}
      </ListSheet>
    </>
  );
}
