export const T = {
  ar: { home: "الرئيسية", watches: "الساعات", collections: "المجموعات", story: "قصتنا", contact: "تواصل", discover: "اكتشف الساعات", ourStory: "قصتنا", all: "الكل",
    allWatches: "كل الساعات", featured: "الأبرز", order: "اطلب الآن", details: "التفاصيل", commitments: "التزاماتنا", faq: "أسئلة شائعة", soon: "الساعات قريباً",
    help: "المساعدة", shop: "المتجر", legal: "معلومات قانونية", whatsapp: "واتساب", models: "موديل", cta: "جاهز تختار ساعتك؟", from: "ابتداء من" },
  fr: { home: "Accueil", watches: "Montres", collections: "Collections", story: "Notre histoire", contact: "Contact", discover: "Découvrir les montres", ourStory: "Notre histoire", all: "Toutes",
    allWatches: "Toutes nos montres", featured: "À la une", order: "Commander", details: "Voir le détail", commitments: "Nos engagements", faq: "Questions fréquentes", soon: "Les montres arrivent bientôt",
    help: "Aide", shop: "Boutique", legal: "Informations légales", whatsapp: "WhatsApp", models: "modèles", cta: "Prêt à choisir ta montre ?", from: "À partir de" },
} as const;
export type Lang = keyof typeof T;
