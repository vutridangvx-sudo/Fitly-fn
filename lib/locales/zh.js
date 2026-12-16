(function (global) {
    global.FITLY_LOCALES = global.FITLY_LOCALES || {};
    global.FITLY_LOCALES.zh = {
        offline_open: '离线配色 · 免费',
        offline_title: '穿搭配色工作室',
        offline_note: '仅提供配色预览。无需上传文件，也不消耗宝石。不模拟衣服的合身度或图案。',
        offline_rotate: '旋转虚拟人物',
        offline_view: '预览模式',
        offline_avatar_3d: '3D 穿搭预览。拖动即可旋转。',
        offline_body: '体型',
        offline_height: '身高',
        offline_top: '上装',
        offline_bottom: '下装',
        offline_dress: '连衣裙',
        offline_jacket: '外套',
        offline_shoes: '鞋子',
        offline_color: '颜色',
        offline_file: '从照片中取色',
        offline_reset: '重置',
        offline_save: '保存 PNG',
        offline_close: '关闭',
        offline_sampled: '已从此设备上的可用单品中取色。你可以在下方调整。',
        offline_manual: '请选择颜色，或打开此设备上的照片。',
        offline_error: '无法读取照片。请选择 JPEG、PNG 或 WebP 文件。',
        offline_avatar: '穿着所选配色服装的风格化人物正面图',
        offline_piece: '服装',
        offline_visible: '显示图层',

        // Header
        gems: '宝石',
        balance: '余额',
        buy_gems: '购买宝石',

        // Sections
        model_section_title: '全身模特照片',
        model_add_photo: '添加照片',
        model_fullbody_hint: '全身照片',
        your_photo: '你的照片',
        upload_photo: '上传',
        select_below: '从下方选择或上传',
        saved_photos: '已保存的照片',
        clothing: '服装',
        paste_url: '粘贴链接',
        right_click_hint: '右键点击服装图片进行试穿',
        recent_clothing: '最近试穿',
        clear_all: '清空',

        // Actions
        try_on_button: '试穿',
        tries_remaining: '次剩余',
        need_more_gems: '宝石不足',
        results: '结果',
        no_results: '暂无结果。试穿衣服来查看结果。',
        copy_image: '复制图片',
        open_product: '打开商品页面',
        rename: '重命名',
        delete: '删除',
        save_outfit: '保存穿搭',
        download: '下载',
        share: '分享',

        // Loading
        processing: '正在生成搭配...',
        loading_tip: 'AI正在分析数百万像素以创建完美结果！',
        finding_style: '正在寻找完美风格...',
        ai_working: 'AI造型师正在施展魔法...',
        almost_done: '快好了，看起来很棒！',
        creating_look: '正在为您打造造型...',
        mixing_colors: '正在美丽地搭配颜色...',
        loading_stage: {
            preparing: {
                label: '准备',
                note: '正在准备图片和编辑请求。',
            },
            uploading: {
                label: '上传',
                note: '正在将图片上传到处理流程。',
            },
            generating: {
                label: '生成',
                note: 'AI 正在生成更新后的穿搭效果。',
            },
            finalizing: {
                label: '完成',
                note: '正在检查结果并完成保存。',
            },
        },

        // Success/Error
        success: '试穿成功！',
        error_generic: '出现错误。请重试。',
        error_insufficient_gems: '宝石不足。请购买更多。',
        error_network: '网络错误。请检查连接。',

        // Auth
        login_to_try: '登录以试穿和保存',
        continue_google: '使用Google登录',
        not_logged_in: '未登录',
        opening_login: '正在打开{provider}登录...',
        login_success: '登录成功！🎉',
        login_error: '登录失败，请重试。',

        // Settings
        language: '语言',
        search: '搜索',
        shortcuts: '快捷键',
        changed_to: '已切换到中文',
        theme: '主题',
        dark: '深色',
        light: '浅色',
        loading_label: '加载中...',
        show_hidden_outfits: '显示隐藏项',
        sample_badge: '示例',
        tried_badge: '已试穿',
        add_to_collection: '添加到收藏',

        // Gems packages
        starter_pack: '入门套餐',
        pro_pack: '专业套餐',
        premium_pack: '高级套餐',
        popular: '热门',
        best_value: '最划算',
        payment_note: '通过Polar.sh安全支付',

        // User models
        my_photos: '我的照片',
        add_photo: '添加照片',
        set_default: '设为默认',
        photo_added: '已添加照片',
        photo_deleted: '已删除照片',
        default_set: '已设为默认照片',

        // Clothing history
        clothing_selected: '已选择服装',
        clothing_saved: '已保存到收藏！',
        quick_try: '快速试穿',
        has_product_link: '有商品链接',

        // Popups
        popup_opened: '已打开弹窗',
        popup_closed: '已关闭弹窗',
        result_saved: '已保存结果！',
        copied_to_clipboard: '已复制！可粘贴到微信等',
        could_not_copy: '无法复制',

        // Time
        just_now: '刚刚',
        minutes_ago: '{count}分钟前',
        hours_ago: '{count}小时前',
        days_ago: '{count}天前',
        weeks_ago: '{count}周前',
        months_ago: '{count}个月前',
        image_unstable_title: '该图片暂时无法稳定显示',
        image_unstable_description: 'Fitly 已找到图片元素，但侧边栏无法加载真实图片。该网站可能屏蔽了直接图片链接，或使用了缩放/轮播动态替换图片。请使用“选取区域”来截取你当前看到的内容。',
        image_unstable_warning: '图片已添加；如果预览异常，请改用区域选择重新获取更稳定的图片。',
        image_confirmation_failed: '无法确认该图片，请使用区域选择。',
        lightbox: {
            zoom_in: '放大',
            zoom_out: '缩小',
            reset: '重置缩放',
            download: '下载图片',
            close: '关闭 (Esc)',
        },
        cannot_select: {
            protected_title: '此页面无法选择图片',
            protected_description: '这是受保护的系统页面。请打开电商网站再进行试穿。',
            script_title: '无法启动图片选择',
            script_description: '该网站可能阻止了扩展程序运行。',
            paste_now: '立即粘贴 URL',
        },

        // Hover Button (Content Script)
        hover_btn: {
            try_on: '试穿',
            add_wardrobe: '衣柜',
            loading: '打开中...',
            adding: '添加中...',
            added: '已添加！',
            tooltip_try: '用Fitly试穿',
            tooltip_wardrobe: '添加到Fitly衣柜',
        },
    };
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : self));
