-- 04/12 — Moteur financier COD : fiche financière produit, coûts figés, pub détaillée par campagne.
-- Ne modifie AUCUNE donnée existante (ajouts uniquement).

-- 1. Fiche financière produit (déclencheurs de coûts)
alter table products add column if not exists supplier_terms text not null default 'delivered'; -- delivered | shipped
alter table products add column if not exists fail_cost_mad numeric not null default 0;         -- coût d'un échec de livraison / retour
alter table products add column if not exists lead_cost_mad numeric not null default 0;         -- coût par lead
alter table products add column if not exists target_profit_per_delivered_mad numeric;          -- objectif bénéfice / livrée (null = non défini)

-- 2. Historique des fiches financières (une ligne par modification)
create table if not exists product_finance_history (
  id bigserial primary key,
  product_id uuid not null references products(id) on delete cascade,
  changed_at timestamptz not null default now(),
  changed_by uuid,
  values jsonb not null
);
alter table product_finance_history enable row level security;

-- 3. Coûts figés au moment de la commande (une modif du prix fournisseur ne réécrit plus le passé)
alter table orders add column if not exists cost_snapshot jsonb;

-- 4. Dépense pub détaillée (compte / campagne / ad set / pub / jour), devise + taux conservés
create table if not exists ad_spend_detail (
  id bigserial primary key,
  platform text not null,
  account_id text not null,
  campaign_id text not null,
  campaign_name text,
  adset_id text not null default '',
  ad_id text not null default '',
  spend_date date not null,
  currency text not null,
  spend_original numeric not null,
  fx_rate numeric not null,
  fx_source text,
  spend_mad numeric not null,
  product_id uuid references products(id),
  attribution text not null default 'unattributed', -- mapped | keyword | shared | unattributed
  synced_at timestamptz not null default now(),
  unique (platform, account_id, campaign_id, adset_id, ad_id, spend_date)
);
create index if not exists ad_spend_detail_date on ad_spend_detail (spend_date);
create index if not exists ad_spend_detail_product on ad_spend_detail (product_id, spend_date);
alter table ad_spend_detail enable row level security;

-- 5. Mapping stable campagne → produit (par ID, plus par nom). shares = répartition si multi-produits.
create table if not exists campaign_product_map (
  platform text not null,
  campaign_id text not null,
  product_id uuid references products(id),
  shares jsonb,
  note text,
  updated_at timestamptz not null default now(),
  primary key (platform, campaign_id)
);
alter table campaign_product_map enable row level security;
