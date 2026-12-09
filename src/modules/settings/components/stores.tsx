import { BackLink, Badge, EmptyState, Notice, Page, Section } from "@/ui";
import { WarehouseIcon } from "@/ui/icons";
import {
  needsClassification,
  parentCandidates,
  sortStores,
  STORE_KINDS,
  storeKindInfo,
  storeLabel,
  storeSummary,
} from "../domain/stores";
import type { StoreRow } from "../types";
import type { SaveAction } from "./form-parts";
import { Lede, RowLink, RowList } from "./parts";
import { StoreForm } from "./store-form";

function StoreRowLink({ basePath, store }: { basePath: string; store: StoreRow }) {
  const waiting = needsClassification(store);
  return (
    <RowLink
      href={`${basePath}/stores/${store.id}`}
      title={storeLabel(store)}
      detail={waiting ? `קוד קומקס ${store.comax_code}` : `${storeKindInfo(store.kind).label}. ${storeSummary(store)}`}
      muted={!store.is_active}
      aside={waiting ? <Badge tone="warning">לסווג</Badge> : undefined}
    />
  );
}

export function StoresScreen({ basePath, stores }: { basePath: string; stores: StoreRow[] }) {
  const sorted = sortStores(stores);
  const waiting = sorted.filter(needsClassification);
  const rest = sorted.filter((s) => !needsClassification(s));

  return (
    <Page>
      <BackLink href={basePath}>הגדרות</BackLink>

      {waiting.length > 0 ? (
        <Section title="מחכים לסיווג">
          <Notice title="המלאי של המחסנים האלה לא נספר">
            הם הגיעו מקומקס ועוד לא נבחר להם סוג. עד אז הם לא נכנסים לשווי המלאי, להצעות ההזמנה ולהעברות.
          </Notice>
          <RowList label="מחסנים שמחכים לסיווג">
            {waiting.map((store) => (
              <StoreRowLink key={store.id} basePath={basePath} store={store} />
            ))}
          </RowList>
        </Section>
      ) : null}

      <Section title="סניפים ומחסנים">
        {rest.length === 0 && waiting.length === 0 ? (
          <EmptyState icon={<WarehouseIcon />} title="עוד אין מחסנים">
            <p>המחסנים מגיעים מקומקס בריצה הלילית הראשונה. כשיגיעו, יופיעו כאן לסיווג.</p>
          </EmptyState>
        ) : rest.length === 0 ? (
          <p className="text-ink-muted">עוד לא סווג אף מחסן.</p>
        ) : (
          <RowList label="סניפים ומחסנים מסווגים">
            {rest.map((store) => (
              <StoreRowLink key={store.id} basePath={basePath} store={store} />
            ))}
          </RowList>
        )}
      </Section>

      <Section title="מה כל סוג גורם">
        <dl className="grid max-w-prose gap-x-6 gap-y-3 sm:grid-cols-[auto_1fr]">
          {STORE_KINDS.filter((k) => k.kind !== "unclassified").map((k) => (
            <div key={k.kind} className="contents">
              <dt className="font-medium text-ink">{k.label}</dt>
              <dd className="-mt-2 text-sm text-ink-muted sm:mt-0">{k.effect}</dd>
            </div>
          ))}
        </dl>
      </Section>
    </Page>
  );
}

type StoreEditScreenProps = { basePath: string; store: StoreRow; stores: StoreRow[]; action: SaveAction };

export function StoreEditScreen({ basePath, store, stores, action }: StoreEditScreenProps) {
  const backHref = `${basePath}/stores`;
  return (
    <Page>
      <BackLink href={backHref}>סניפים ומחסנים</BackLink>
      <Lede title={storeLabel(store)}>
        {store.name}, קוד קומקס <span className="num">{store.comax_code}</span>.
      </Lede>

      {needsClassification(store) ? (
        <Notice title="המחסן הזה עוד לא סווג">בחר לו סוג. עד אז המלאי שלו לא נספר בשום חישוב.</Notice>
      ) : null}

      <StoreForm
        store={{
          id: store.id,
          name: store.name,
          shortName: store.short_name ?? "",
          kind: store.kind,
          countsInInventory: store.counts_in_inventory,
          isSalesPoint: store.is_sales_point,
          parentStoreId: store.parent_store_id,
          isActive: store.is_active,
        }}
        parents={parentCandidates(store.id, stores).map((s) => ({ id: s.id, label: storeLabel(s) }))}
        action={action}
        backHref={backHref}
      />
    </Page>
  );
}
