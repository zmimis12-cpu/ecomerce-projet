// Catalogue de DÉMONSTRATION fourni avec le design (photos Unsplash provisoires). Affiché seulement tant qu'aucun vrai produit n'est publié
// dans la boutique ; jamais commandable (voir mt-product.tsx).
export type CollectionKey = 'all' | 'homme' | 'femme' | 'couple' | 'nouveautes' | 'promotions';

export interface ProductVariant {
  id: string;
  label: string;
  colorHex: string;
  image: string;
  inStock: boolean;
}

export interface Product {
  /** true = produit de démonstration (jamais commandable) */
  demo?: boolean;
  /** collections supplémentaires (slugs) */
  categories?: string[];
  bullets?: string[];
  groupName?: string;
  id: string;
  slug: string;
  name: string;
  subtitle: string;
  category: string;
  isNew?: boolean;
  isBestSeller?: boolean;
  priceMad: number;
  compareAtMad?: number;
  style: string;
  inStock: boolean;
  images: string[];
  variants: ProductVariant[];
  specs: Record<string, string>;
  benefits: string[];
}

export const MOROCCAN_CITIES = [
  'Casablanca', 'Rabat', 'Marrakech', 'Tanger', 'Fès', 'Agadir', 'Meknès',
  'Oujda', 'Kénitra', 'Tétouan', 'Safi', 'Mohammedia', 'El Jadida', 'Beni Mellal',
  'Nador', 'Taza', 'Settat', 'Berrechid', 'Khemisset', 'Khouribga', 'Larache', 'Salé'
];

export const HERO_IMAGE = 'https://images.unsplash.com/photo-1524592094714-0f0654e20314?auto=format&fit=crop&w=1200&q=85';

export const COLLECTION_BANNERS: Record<'homme' | 'femme' | 'couple', string> = {
  homme: 'https://images.unsplash.com/photo-1522312346375-d1a52e2b99b3?auto=format&fit=crop&w=900&q=80',
  femme: 'https://images.unsplash.com/photo-1508685096489-7aacd43bd3b1?auto=format&fit=crop&w=900&q=80',
  couple: 'https://images.unsplash.com/photo-1539874754764-5a96559165b0?auto=format&fit=crop&w=900&q=80',
};

// DEMO DATA — Remplacer par l'API Hajtek Zone filtrée par store_id="montreliya"
export const DEMO_PRODUCTS: Product[] = [
  {
    id: 'MT-H-001',
    slug: 'chronographe-atlas-acier',
    name: 'Chronographe Atlas Acier',
    subtitle: 'Boîtier 42mm · Verre minéral renforcé',
    category: 'homme',
    isNew: true,
    isBestSeller: true,
    priceMad: 349,
    compareAtMad: 499,
    style: 'Classique',
    inStock: true,
    images: [
      'https://images.unsplash.com/photo-1524592094714-0f0654e20314?auto=format&fit=crop&w=900&q=80',
      'https://images.unsplash.com/photo-1522312346375-d1a52e2b99b3?auto=format&fit=crop&w=900&q=80',
      'https://images.unsplash.com/photo-1547996160-81dfa63595aa?auto=format&fit=crop&w=900&q=80'
    ],
    variants: [
      { id: 'MT-H-001-BLK', label: 'Noir Carbone / Acier', colorHex: '#141414', image: 'https://images.unsplash.com/photo-1524592094714-0f0654e20314?auto=format&fit=crop&w=900&q=80', inStock: true },
      { id: 'MT-H-001-GLD', label: 'Cadran Or Champagne', colorHex: '#B89B65', image: 'https://images.unsplash.com/photo-1522312346375-d1a52e2b99b3?auto=format&fit=crop&w=900&q=80', inStock: true }
    ],
    specs: {
      'Mouvement': 'Quartz japonais haute précision',
      'Diamètre du boîtier': '42 mm',
      'Bracelet': 'Acier inoxydable 316L',
      'Étanchéité': '3 ATM (éclaboussures & pluie)',
      'Garantie': '6 mois (mouvement)'
    },
    benefits: ['Finition brossée résistante aux rayures', 'Fermoir déployant sécurisé', 'Paiement à la livraison (COD)']
  },
  {
    id: 'MT-F-001',
    slug: 'celeste-or-champagne',
    name: 'Céleste Or Champagne',
    subtitle: 'Boîtier 32mm · Maille milanaise fine',
    category: 'femme',
    isNew: true,
    isBestSeller: true,
    priceMad: 299,
    compareAtMad: 429,
    style: 'Élégante',
    inStock: true,
    images: [
      'https://images.unsplash.com/photo-1508685096489-7aacd43bd3b1?auto=format&fit=crop&w=900&q=80',
      'https://images.unsplash.com/photo-1548169874-53e85f753f1e?auto=format&fit=crop&w=900&q=80'
    ],
    variants: [
      { id: 'MT-F-001-GLD', label: 'Or Champagne', colorHex: '#B89B65', image: 'https://images.unsplash.com/photo-1508685096489-7aacd43bd3b1?auto=format&fit=crop&w=900&q=80', inStock: true },
      { id: 'MT-F-001-SLV', label: 'Argent Minimaliste', colorHex: '#C8C8C8', image: 'https://images.unsplash.com/photo-1548169874-53e85f753f1e?auto=format&fit=crop&w=900&q=80', inStock: true }
    ],
    specs: {
      'Mouvement': 'Quartz japonais silencieux',
      'Diamètre du boîtier': '32 mm',
      'Bracelet': 'Maille milanaise ajustable',
      'Étanchéité': '3 ATM'
    },
    benefits: ['Format léger adapté au poignet fin', 'Paiement en espèces à la réception']
  },
  {
    id: 'MT-C-001',
    slug: 'duo-heritage-couple',
    name: 'Duo Héritage — Coffret Couple',
    subtitle: 'Homme 40mm + Femme 32mm · Écrin duo',
    category: 'couple',
    isBestSeller: true,
    priceMad: 549,
    compareAtMad: 799,
    style: 'Classique',
    inStock: true,
    images: [
      'https://images.unsplash.com/photo-1539874754764-5a96559165b0?auto=format&fit=crop&w=900&q=80'
    ],
    variants: [
      { id: 'MT-C-001-BLK', label: 'Noir & Or Champagne', colorHex: '#141414', image: 'https://images.unsplash.com/photo-1539874754764-5a96559165b0?auto=format&fit=crop&w=900&q=80', inStock: true }
    ],
    specs: {
      'Contenu': '2 montres assorties + écrin double',
      'Tailles': '40 mm (Homme) / 32 mm (Femme)'
    },
    benefits: ['Coffret duo prêt à offrir', 'Commande express sans compte']
  },
  {
    id: 'MT-H-002',
    slug: 'casablanca-classique-cuir',
    name: 'Casablanca Classique',
    subtitle: 'Boîtier 40mm · Bracelet cuir',
    category: 'homme',
    priceMad: 279,
    style: 'Classique',
    inStock: true,
    images: [
      'https://images.unsplash.com/photo-1547996160-81dfa63595aa?auto=format&fit=crop&w=900&q=80'
    ],
    variants: [
      { id: 'MT-H-002-BRN', label: 'Cuir Brun / Cadran Crème', colorHex: '#4A3A2C', image: 'https://images.unsplash.com/photo-1547996160-81dfa63595aa?auto=format&fit=crop&w=900&q=80', inStock: true }
    ],
    specs: { 'Mouvement': 'Quartz japonais', 'Diamètre du boîtier': '40 mm' },
    benefits: ['Style polyvalent quotidien', 'Paiement à la livraison']
  },
  {
    id: 'MT-F-002',
    slug: 'noor-minimal-noir',
    name: 'Noor Minimal Noir',
    subtitle: 'Boîtier 30mm · Index fins',
    category: 'femme',
    isNew: true,
    priceMad: 259,
    style: 'Minimaliste',
    inStock: true,
    images: [
      'https://images.unsplash.com/photo-1548169874-53e85f753f1e?auto=format&fit=crop&w=900&q=80'
    ],
    variants: [
      { id: 'MT-F-002-BLK', label: 'Noir & Or', colorHex: '#141414', image: 'https://images.unsplash.com/photo-1548169874-53e85f753f1e?auto=format&fit=crop&w=900&q=80', inStock: true }
    ],
    specs: { 'Mouvement': 'Quartz japonais', 'Diamètre du boîtier': '30 mm' },
    benefits: ['Cadran épuré très lisible', 'Commande rapide sur mobile']
  }
];
