(function (global) {
    global.FITLY_LOCALES = global.FITLY_LOCALES || {};
    global.FITLY_LOCALES.es = {
        offline_open: 'Combinar colores sin conexión · Gratis',
        offline_title: 'Estudio de color para conjuntos',
        offline_note: 'Solo vista previa de colores. No se suben archivos ni se usan gemas. No se simulan el ajuste ni los estampados.',
        offline_rotate: 'Girar avatar',
        offline_view: 'Modo de vista previa',
        offline_avatar_3d: 'Vista previa del conjunto en 3D. Arrastra para girar.',
        offline_body: 'Complexión',
        offline_height: 'Altura',
        offline_top: 'Prenda superior',
        offline_bottom: 'Prenda inferior',
        offline_dress: 'Vestido',
        offline_jacket: 'Chaqueta',
        offline_shoes: 'Zapatos',
        offline_color: 'Color',
        offline_file: 'Elegir un color de una foto',
        offline_reset: 'Restablecer',
        offline_save: 'Guardar PNG',
        offline_close: 'Cerrar',
        offline_sampled: 'Colores extraídos de prendas disponibles en este dispositivo. Ajústalos abajo.',
        offline_manual: 'Elige colores o abre una foto de este dispositivo.',
        offline_error: 'No se pudo leer la foto. Elige un archivo JPEG, PNG o WebP.',
        offline_avatar: 'Vista frontal de un avatar estilizado con prendas de los colores seleccionados',
        offline_piece: 'Prenda',
        offline_visible: 'Mostrar capa',

        // Header
        gems: 'gemas',
        balance: 'Saldo',
        buy_gems: 'Comprar Gemas',

        // Sections
        model_section_title: 'Foto de cuerpo completo',
        model_add_photo: 'AGREGAR FOTO',
        model_fullbody_hint: 'Foto de cuerpo completo',
        your_photo: 'Tu Foto',
        upload_photo: 'Subir',
        select_below: 'Selecciona abajo o sube',
        saved_photos: 'Fotos Guardadas',
        clothing: 'Ropa',
        paste_url: 'Pegar URL',
        right_click_hint: 'Clic derecho en la imagen para probar',
        recent_clothing: 'Probado Recientemente',
        clear_all: 'Borrar Todo',

        // Actions
        try_on_button: 'Probar',
        tries_remaining: 'pruebas restantes',
        need_more_gems: 'Necesitas más gemas',
        results: 'Resultados',
        no_results: 'Aún no hay resultados. Prueba ropa para ver los resultados.',
        copy_image: 'Copiar imagen',
        open_product: 'Abrir página del producto',
        rename: 'Renombrar',
        delete: 'Eliminar',
        save_outfit: 'Guardar outfit',
        download: 'Descargar',
        share: 'Compartir',

        // Loading
        processing: 'Creando tu outfit...',
        loading_tip: '¡La IA está analizando millones de píxeles para crear el resultado perfecto!',
        finding_style: 'Buscando el estilo perfecto...',
        ai_working: 'El estilista AI está haciendo magia...',
        almost_done: '¡Casi listo, te ves fabuloso!',
        creating_look: 'Creando tu look...',
        mixing_colors: 'Combinando colores hermosamente...',
        loading_stage: {
            preparing: {
                label: 'Preparar',
                note: 'Preparando imágenes y solicitud de edición.',
            },
            uploading: {
                label: 'Subir',
                note: 'Subiendo imágenes al flujo de procesamiento.',
            },
            generating: {
                label: 'Generar',
                note: 'La IA está generando el outfit actualizado.',
            },
            finalizing: {
                label: 'Finalizar',
                note: 'Verificando el resultado y terminando el guardado.',
            },
        },

        // Success/Error
        success: '¡Prueba exitosa!',
        error_generic: 'Algo salió mal. Por favor, inténtalo de nuevo.',
        error_insufficient_gems: 'Gemas insuficientes. Por favor, compra más.',
        error_network: 'Error de red. Verifica tu conexión.',

        // Auth
        login_to_try: 'Inicia sesión para probar y guardar',
        continue_google: 'Continuar con Google',
        not_logged_in: 'No conectado',
        opening_login: 'Abriendo inicio de sesión con {provider}...',
        login_success: '¡Inicio de sesión exitoso! 🎉',
        login_error: 'Error al iniciar sesión. Inténtelo de nuevo.',

        // Settings
        language: 'Idioma',
        search: 'Buscar',
        shortcuts: 'Atajos',
        changed_to: 'Cambiado a Español',
        theme: 'Tema',
        dark: 'Oscuro',
        light: 'Claro',
        loading_label: 'Cargando...',
        show_hidden_outfits: 'Mostrar ocultos',
        sample_badge: 'Muestra',
        tried_badge: 'Probado',
        add_to_collection: 'Añadir a colección',

        // Gems packages
        starter_pack: 'Pack Inicial',
        pro_pack: 'Pack Pro',
        premium_pack: 'Pack Premium',
        popular: 'Popular',
        best_value: 'Mejor Valor',
        payment_note: 'Pago seguro vía Polar.sh',

        // User models
        my_photos: 'Mis Fotos',
        add_photo: 'Añadir Foto',
        set_default: 'Establecer como predeterminado',
        photo_added: 'Foto añadida',
        photo_deleted: 'Foto eliminada',
        default_set: 'Establecida como foto predeterminada',

        // Clothing history
        clothing_selected: 'Ropa seleccionada',
        clothing_saved: '¡Guardado en colección!',
        quick_try: 'Prueba rápida',
        has_product_link: 'Tiene enlace de producto',

        // Popups
        popup_opened: 'Popup abierto',
        popup_closed: 'Popup cerrado',
        result_saved: '¡Resultado guardado!',
        copied_to_clipboard: '¡Copiado! Pega en WhatsApp, etc.',
        could_not_copy: 'No se pudo copiar',

        // Time
        just_now: 'Ahora mismo',
        minutes_ago: 'hace {count} minutos',
        hours_ago: 'hace {count} horas',
        days_ago: 'hace {count} días',
        weeks_ago: 'hace {count} semanas',
        months_ago: 'hace {count} meses',
        image_unstable_title: 'Esta imagen aún no se muestra de forma estable',
        image_unstable_description: 'Fitly encontró el elemento, pero el panel lateral no pudo cargar la imagen real. Este sitio puede bloquear URLs directas o cambiar la imagen con zoom/carrusel. Usa "Seleccionar área en la página" para capturar exactamente lo que ves.',
        image_unstable_warning: 'La imagen se añadió, pero si la vista previa falla usa selección de área para una captura más estable.',
        image_confirmation_failed: 'No se pudo confirmar esta imagen. Usa selección por área.',
        lightbox: {
            zoom_in: 'Acercar',
            zoom_out: 'Alejar',
            reset: 'Restablecer zoom',
            download: 'Descargar imagen',
            close: 'Cerrar (Esc)',
        },
        cannot_select: {
            protected_title: 'No se pueden seleccionar imágenes en esta página',
            protected_description: 'Esta es una página de sistema protegida. Abre un sitio de compras para probar ropa.',
            script_title: 'No se puede iniciar la selección de imagen',
            script_description: 'Este sitio puede estar bloqueando la extensión.',
            paste_now: 'Pegar URL ahora',
        },

        // Hover Button (Content Script)
        hover_btn: {
            try_on: 'Probar',
            add_wardrobe: 'Armario',
            loading: 'Abriendo...',
            adding: 'Añadiendo...',
            added: '¡Añadido!',
            tooltip_try: 'Probar con Fitly',
            tooltip_wardrobe: 'Añadir al armario Fitly',
        },
    };
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : self));
