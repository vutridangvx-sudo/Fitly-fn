(function (global) {
    global.FITLY_LOCALES = global.FITLY_LOCALES || {};
    global.FITLY_LOCALES.fr = {
        offline_open: 'Associer des couleurs hors ligne · Gratuit',
        offline_title: 'Atelier de couleurs pour tenues',
        offline_note: 'Aperçu des couleurs uniquement. Aucun fichier envoyé, aucune gemme utilisée. La coupe et les motifs ne sont pas simulés.',
        offline_rotate: 'Faire pivoter l’avatar',
        offline_view: 'Mode d’aperçu',
        offline_avatar_3d: 'Aperçu de la tenue en 3D. Faites glisser pour la faire pivoter.',
        offline_body: 'Morphologie',
        offline_height: 'Taille',
        offline_top: 'Haut',
        offline_bottom: 'Bas',
        offline_dress: 'Robe',
        offline_jacket: 'Veste',
        offline_shoes: 'Chaussures',
        offline_color: 'Couleur',
        offline_file: 'Prélever une couleur sur une photo',
        offline_reset: 'Réinitialiser',
        offline_save: 'Enregistrer en PNG',
        offline_close: 'Fermer',
        offline_sampled: 'Couleurs prélevées sur les articles disponibles sur cet appareil. Ajustez-les ci-dessous.',
        offline_manual: 'Choisissez des couleurs ou ouvrez une photo sur cet appareil.',
        offline_error: 'Impossible de lire la photo. Choisissez un fichier JPEG, PNG ou WebP.',
        offline_avatar: 'Vue de face d’un avatar stylisé portant des vêtements aux couleurs sélectionnées',
        offline_piece: 'Vêtement',
        offline_visible: 'Afficher le calque',

        // Header
        gems: 'gemmes',
        balance: 'Solde',
        buy_gems: 'Acheter des Gemmes',

        // Sections
        model_section_title: 'Photo modèle corps entier',
        model_add_photo: 'AJOUTER PHOTO',
        model_fullbody_hint: 'Photo corps entier',
        your_photo: 'Votre Photo',
        upload_photo: 'Télécharger',
        select_below: 'Sélectionnez ci-dessous ou téléchargez',
        saved_photos: 'Photos Enregistrées',
        clothing: 'Vêtement',
        paste_url: 'Coller URL',
        right_click_hint: 'Clic droit sur l\'image pour essayer',
        recent_clothing: 'Essayés Récemment',
        clear_all: 'Tout Effacer',

        // Actions
        try_on_button: 'Essayer',
        tries_remaining: 'essais restants',
        need_more_gems: 'Plus de gemmes nécessaires',
        results: 'Résultats',
        no_results: 'Pas encore de résultats. Essayez des vêtements pour voir les résultats.',
        copy_image: 'Copier l\'image',
        open_product: 'Ouvrir la page produit',
        rename: 'Renommer',
        delete: 'Supprimer',
        save_outfit: 'Enregistrer la tenue',
        download: 'Télécharger',
        share: 'Partager',

        // Loading
        processing: 'Création de votre tenue...',
        loading_tip: 'L\'IA analyse des millions de pixels pour créer le résultat parfait !',
        finding_style: 'Recherche du style parfait...',
        ai_working: 'Le styliste IA fait sa magie...',
        almost_done: 'Presque fini, ça a l\'air fabuleux !',
        creating_look: 'Création de votre look...',
        mixing_colors: 'Association harmonieuse des couleurs...',
        loading_stage: {
            preparing: {
                label: 'Préparer',
                note: 'Préparation des images et de la demande d\'édition.',
            },
            uploading: {
                label: 'Envoyer',
                note: 'Envoi des images dans le pipeline de traitement.',
            },
            generating: {
                label: 'Générer',
                note: 'L\'IA génère la tenue mise à jour.',
            },
            finalizing: {
                label: 'Finaliser',
                note: 'Vérification du résultat et finalisation de l\'enregistrement.',
            },
        },

        // Success/Error
        success: 'Essai réussi !',
        error_generic: 'Une erreur s\'est produite. Veuillez réessayer.',
        error_insufficient_gems: 'Gemmes insuffisantes. Veuillez en acheter.',
        error_network: 'Erreur réseau. Vérifiez votre connexion.',

        // Auth
        login_to_try: 'Connectez-vous pour essayer et sauvegarder',
        continue_google: 'Continuer avec Google',
        not_logged_in: 'Non connecté',
        opening_login: 'Ouverture de la connexion {provider}...',
        login_success: 'Connexion réussie ! 🎉',
        login_error: 'Échec de la connexion. Veuillez réessayer.',

        // Settings
        language: 'Langue',
        search: 'Rechercher',
        shortcuts: 'Raccourcis',
        changed_to: 'Changé en Français',
        theme: 'Thème',
        dark: 'Sombre',
        light: 'Clair',
        loading_label: 'Chargement...',
        show_hidden_outfits: 'Afficher les masqués',
        sample_badge: 'Exemple',
        tried_badge: 'Déjà essayé',
        add_to_collection: 'Ajouter à la collection',

        // Gems packages
        starter_pack: 'Pack Débutant',
        pro_pack: 'Pack Pro',
        premium_pack: 'Pack Premium',
        popular: 'Populaire',
        best_value: 'Meilleur Rapport',
        payment_note: 'Paiement sécurisé via Polar.sh',

        // User models
        my_photos: 'Mes Photos',
        add_photo: 'Ajouter Photo',
        set_default: 'Définir par défaut',
        photo_added: 'Photo ajoutée',
        photo_deleted: 'Photo supprimée',
        default_set: 'Définie comme photo par défaut',

        // Clothing history
        clothing_selected: 'Vêtement sélectionné',
        clothing_saved: 'Enregistré dans la collection !',
        quick_try: 'Essai rapide',
        has_product_link: 'A un lien produit',

        // Popups
        popup_opened: 'Popup ouvert',
        popup_closed: 'Popup fermé',
        result_saved: 'Résultat enregistré !',
        copied_to_clipboard: 'Copié ! Collez dans Messenger, etc.',
        could_not_copy: 'Impossible de copier',

        // Time
        just_now: 'À l\'instant',
        minutes_ago: 'il y a {count} minutes',
        hours_ago: 'il y a {count} heures',
        days_ago: 'il y a {count} jours',
        weeks_ago: 'il y a {count} semaines',
        months_ago: 'il y a {count} mois',
        image_unstable_title: 'Cette image ne s\'affiche pas encore de façon stable',
        image_unstable_description: 'Fitly a trouvé l\'élément, mais la barre latérale n\'a pas pu charger l\'image réelle. Ce site peut bloquer les URL directes ou remplacer l\'image via zoom/carrousel. Utilisez "Sélectionner une zone sur la page" pour capturer exactement ce que vous voyez.',
        image_unstable_warning: 'L\'image a été ajoutée, mais si l\'aperçu bugue utilisez la sélection de zone pour une capture plus stable.',
        image_confirmation_failed: 'Impossible de confirmer cette image. Utilisez la sélection de zone.',
        lightbox: {
            zoom_in: 'Zoomer',
            zoom_out: 'Dézoomer',
            reset: 'Réinitialiser le zoom',
            download: 'Télécharger l\'image',
            close: 'Fermer (Esc)',
        },
        cannot_select: {
            protected_title: 'Impossible de sélectionner des images sur cette page',
            protected_description: 'Il s\'agit d\'une page système protégée. Ouvrez un site e-commerce pour essayer des vêtements.',
            script_title: 'Impossible de démarrer la sélection d\'image',
            script_description: 'Ce site peut bloquer l\'extension.',
            paste_now: 'Coller l\'URL maintenant',
        },

        // Hover Button (Content Script)
        hover_btn: {
            try_on: 'Essayer',
            add_wardrobe: 'Garde-robe',
            loading: 'Ouverture...',
            adding: 'Ajout...',
            added: 'Ajouté !',
            tooltip_try: 'Essayer avec Fitly',
            tooltip_wardrobe: 'Ajouter à la garde-robe Fitly',
        },
    };
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : self));
