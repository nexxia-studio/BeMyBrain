"use client";

// Curseurs nexxia-design (spec todo-pro, UI) : VARIANCE 3 · MOTION 3 · DENSITY 6.
// Formulaire de la feuille Clients : nom, parent (liste native : accessible, aucun menu ancré, clavier iOS
// intact), Archiver / Désarchiver. Ne connaît aucune Server Action : l'appelant donne `actions` (testable seul).
// Chaque appel passe par `settleAction` ; échec → message dans la feuille, saisie gardée. Après un `await`, les
// mises à jour reviennent dans `startTransition` (gotchas). Le serveur ne renvoie jamais un nom : le bouton
// « Désarchiver <nom> » prend le nom dans la liste chargée (`clients`), par l'identifiant du serveur.
import { useTranslations } from "next-intl";
import { type FormEvent, useId, useState, useTransition } from "react";

import { settleAction } from "@/lib/settle-action";
import type { ClientsErrorCode } from "@/modules/clients/errors";
import type { ClientRow, ClientSpace } from "@/modules/clients/screen";

import type { ScreenActionResult } from "../../app/(app)/screen-action";

export type ClientActions = Record<
  "create" | "update" | "archive" | "unarchive",
  (params: unknown) => Promise<ScreenActionResult<ClientsErrorCode>>
>;

export type SheetTarget =
  | { mode: "create"; space: ClientSpace }
  | { mode: "edit"; space: ClientSpace; client: ClientRow };

// Un enregistrement par code du module (Record : le compilateur refuse un code oublié). `errors.ts` n'est pas
// importé ici : il tire zod dans le bundle client (CSP « eval », gotchas).
const KNOWN_CODES: Record<ClientsErrorCode, true> = {
  invalid_params: true,
  name_too_long: true,
  client_not_found: true,
  client_name_taken: true,
  client_depth: true,
  client_context_mismatch: true,
  client_parent_archived: true,
  client_private_context: true,
  context_not_found: true,
  client_busy: true,
};

/** Recopie de `CLIENT_NAME_MAX` (schemas.ts, avec zod), pour la borne du champ. */
const NAME_LIMIT = 80;

const FIELD_CLASSES =
  "min-h-11 w-full rounded-lg border border-input bg-row px-3.5 text-base text-foreground outline-none placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring read-only:opacity-60";
const PRIMARY_BUTTON_CLASSES =
  "min-h-11 cursor-pointer rounded-full bg-primary px-5 text-body font-semibold text-primary-foreground hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60";
const SECONDARY_BUTTON_CLASSES =
  "min-h-11 cursor-pointer rounded-full border border-border bg-secondary px-5 text-body font-semibold text-secondary-foreground disabled:cursor-not-allowed disabled:opacity-60";

type ClientFormProps = {
  target: SheetTarget;
  /** Tous les clients chargés, tous espaces : un nom est unique dans le workspace. */
  clients: ClientRow[];
  actions: ClientActions;
  /** Enregistré : l'appelant ferme la feuille et recharge. */
  onDone: () => void;
  nameRef: React.RefObject<HTMLInputElement | null>;
};

export function ClientForm({
  target,
  clients,
  actions,
  onDone,
  nameRef,
}: ClientFormProps) {
  const t = useTranslations("clients.sheet");
  const tErrors = useTranslations("clients.errors");
  const errorId = useId();
  const client = target.mode === "edit" ? target.client : null;
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState(client?.name ?? "");
  const [parentId, setParentId] = useState(client?.parentId ?? "");
  const [error, setError] = useState<string | null>(null);
  /** Client archivé qui porte le nom demandé (réponse `client_name_taken`). */
  const [takenId, setTakenId] = useState<string | null>(null);

  const byId = new Map(clients.map((c) => [c.id, c]));
  const hasBrands =
    client !== null && clients.some((c) => c.parentId === client.id);
  const parents = target.space.clients.filter(
    (c) => c.parentId === null && !c.archived && c.id !== client?.id,
  );
  // Archivé trouvé dans la liste chargée ; un identifiant inconnu n'offre aucun bouton.
  const unarchiveTarget =
    (takenId !== null ? byId.get(takenId) : undefined) ??
    (client?.archived ? client : undefined);

  /** Un appel à la fois ; `onOk` s'exécute seulement si c'est enregistré. */
  function run(
    call: () => Promise<ScreenActionResult<ClientsErrorCode>>,
    onOk: () => void = onDone,
  ) {
    if (pending) return;
    setError(null);
    setTakenId(null);
    startTransition(async () => {
      const outcome = await settleAction(call);
      startTransition(() => {
        if (!outcome.ok) return setError(t("notSaved"));
        const value = outcome.value;
        if (value.ok) return onOk();
        const code = value.code;
        setError(
          code !== undefined && Object.hasOwn(KNOWN_CODES, code)
            ? tErrors(code)
            : t("notSaved"),
        );
        if (code === "client_name_taken" && value.archived && value.id) {
          setTakenId(value.id);
        }
      });
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = name.trim();
    if (cleaned === "") return;
    const parentName =
      parentId === "" ? null : (byId.get(parentId)?.name ?? null);
    if (client === null) {
      run(() =>
        actions.create({
          name: cleaned,
          context: target.space.name,
          ...(parentName !== null && { parent: parentName }),
        }),
      );
      return;
    }
    const changes: { name?: string; parent?: string | null } = {};
    if (cleaned !== client.name) changes.name = cleaned;
    if (parentId !== (client.parentId ?? "")) changes.parent = parentName;
    if (Object.keys(changes).length === 0) return onDone();
    run(() => actions.update({ id: client.id, ...changes }));
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1.5">
        <span className="text-small font-medium text-muted-foreground">
          {t("nameLabel")}
        </span>
        <input
          ref={nameRef}
          type="text"
          value={name}
          readOnly={pending}
          maxLength={NAME_LIMIT}
          autoComplete="off"
          enterKeyHint="done"
          aria-describedby={error !== null ? errorId : undefined}
          onChange={(event) => setName(event.target.value)}
          className={FIELD_CLASSES}
        />
      </label>
      {hasBrands ? (
        <p className="text-small text-muted-foreground">
          {t("parentHasBrands")}
        </p>
      ) : (
        <label className="flex flex-col gap-1.5">
          <span className="text-small font-medium text-muted-foreground">
            {t("parentLabel")}
          </span>
          <select
            value={parentId}
            disabled={pending}
            onChange={(event) => setParentId(event.target.value)}
            className={FIELD_CLASSES}
          >
            <option value="">{t("parentNone")}</option>
            {parents.map((parent) => (
              <option key={parent.id} value={parent.id}>
                {parent.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {error !== null && (
        <p
          id={errorId}
          role="alert"
          className="text-small font-medium text-destructive"
        >
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {unarchiveTarget !== undefined && (
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              run(() => actions.unarchive({ id: unarchiveTarget.id }))
            }
            className={SECONDARY_BUTTON_CLASSES}
          >
            {t("unarchive", { name: unarchiveTarget.name })}
          </button>
        )}
        <button
          type="submit"
          disabled={pending}
          className={PRIMARY_BUTTON_CLASSES}
        >
          {client === null ? t("create") : t("save")}
        </button>
      </div>
      {client !== null && !client.archived && (
        <div className="flex flex-col gap-1.5 border-t border-border pt-3">
          {client.brandCount > 0 && (
            <p className="text-small text-muted-foreground">
              {t("archiveWithBrands", { count: client.brandCount })}
            </p>
          )}
          <button
            type="button"
            disabled={pending}
            onClick={() => run(() => actions.archive({ id: client.id }))}
            className={`${SECONDARY_BUTTON_CLASSES} self-start`}
          >
            {t("archive")}
          </button>
        </div>
      )}
    </form>
  );
}
