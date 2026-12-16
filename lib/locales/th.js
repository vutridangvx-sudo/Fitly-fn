(function (global) {
    global.FITLY_LOCALES = global.FITLY_LOCALES || {};
    global.FITLY_LOCALES.th = {
        offline_open: 'จับคู่สีแบบออฟไลน์ · ฟรี',
        offline_title: 'สตูดิโอจัดสีชุด',
        offline_note: 'ดูตัวอย่างสีเท่านั้น ไม่อัปโหลดไฟล์และไม่ใช้เพชร ระบบไม่จำลองความพอดีหรือลวดลาย',
        offline_rotate: 'หมุนอวตาร',
        offline_view: 'โหมดดูตัวอย่าง',
        offline_avatar_3d: 'ตัวอย่างชุดแบบ 3 มิติ ลากเพื่อหมุน',
        offline_body: 'รูปร่าง',
        offline_height: 'ส่วนสูง',
        offline_top: 'เสื้อ',
        offline_bottom: 'ท่อนล่าง',
        offline_dress: 'ชุดเดรส',
        offline_jacket: 'แจ็กเก็ต',
        offline_shoes: 'รองเท้า',
        offline_color: 'สี',
        offline_file: 'เลือกสีจากรูป',
        offline_reset: 'รีเซ็ต',
        offline_save: 'บันทึก PNG',
        offline_close: 'ปิด',
        offline_sampled: 'นำสีจากไอเทมที่มีอยู่ในอุปกรณ์นี้มาด้วย ปรับสีได้ด้านล่าง',
        offline_manual: 'เลือกสีหรือเปิดรูปในอุปกรณ์นี้',
        offline_error: 'อ่านรูปไม่ได้ โปรดเลือกไฟล์ JPEG, PNG หรือ WebP',
        offline_avatar: 'ภาพด้านหน้าของอวตารที่สวมเสื้อผ้าตามสีที่เลือก',
        offline_piece: 'เครื่องแต่งกาย',
        offline_visible: 'แสดงเลเยอร์',

        // Header
        gems: 'เพชร',
        balance: 'ยอดคงเหลือ',
        buy_gems: 'ซื้อเพชร',

        // Sections
        model_section_title: 'รูปโมเดลเต็มตัว',
        model_add_photo: 'เพิ่มรูป',
        model_fullbody_hint: 'รูปเต็มตัว',
        your_photo: 'รูปของคุณ',
        upload_photo: 'อัปโหลด',
        select_below: 'เลือกจากด้านล่างหรืออัปโหลด',
        saved_photos: 'รูปที่บันทึก',
        clothing: 'เสื้อผ้า',
        paste_url: 'วาง URL',
        right_click_hint: 'คลิกขวาที่รูปเสื้อผ้าเพื่อลอง',
        recent_clothing: 'ลองล่าสุด',
        clear_all: 'ลบทั้งหมด',

        // Actions
        try_on_button: 'ลองสวม',
        tries_remaining: 'ครั้งที่เหลือ',
        need_more_gems: 'เพชรไม่พอ',
        results: 'ผลลัพธ์',
        no_results: 'ยังไม่มีผลลัพธ์ ลองสวมเสื้อผ้าเพื่อดูผลลัพธ์',
        copy_image: 'คัดลอกรูป',
        open_product: 'เปิดหน้าสินค้า',
        rename: 'เปลี่ยนชื่อ',
        delete: 'ลบ',
        save_outfit: 'บันทึกชุด',
        download: 'ดาวน์โหลด',
        share: 'แชร์',

        // Loading
        processing: 'กำลังสร้างชุด...',
        loading_tip: 'AI กำลังวิเคราะห์พิกเซลหลายล้านเพื่อสร้างผลลัพธ์ที่สมบูรณ์แบบ!',
        finding_style: 'กำลังหาสไตล์ที่ลงตัว...',
        ai_working: 'AI สไตลิสต์กำลังทำเวทมนตร์...',
        almost_done: 'เกือบเสร็จแล้ว สวยมาก!',
        creating_look: 'กำลังสร้างลุคให้คุณ...',
        mixing_colors: 'กำลังผสมสีอย่างสวยงาม...',
        loading_stage: {
            preparing: {
                label: 'เตรียม',
                note: 'กำลังเตรียมรูปภาพและคำขอแก้ไข',
            },
            uploading: {
                label: 'อัปโหลด',
                note: 'กำลังอัปโหลดรูปภาพเข้าสู่กระบวนการประมวลผล',
            },
            generating: {
                label: 'สร้าง',
                note: 'AI กำลังสร้างผลลัพธ์ชุดที่อัปเดต',
            },
            finalizing: {
                label: 'เสร็จสิ้น',
                note: 'กำลังตรวจสอบผลลัพธ์และบันทึกให้เสร็จ',
            },
        },

        // Success/Error
        success: 'ลองสำเร็จ!',
        error_generic: 'เกิดข้อผิดพลาด กรุณาลองใหม่',
        error_insufficient_gems: 'เพชรไม่พอ กรุณาซื้อเพิ่ม',
        error_network: 'ข้อผิดพลาดเครือข่าย กรุณาตรวจสอบการเชื่อมต่อ',

        // Auth
        login_to_try: 'เข้าสู่ระบบเพื่อลองและบันทึก',
        continue_google: 'ดำเนินการด้วย Google',
        not_logged_in: 'ยังไม่ได้เข้าสู่ระบบ',
        opening_login: 'กำลังเปิดการเข้าสู่ระบบ {provider}...',
        login_success: 'เข้าสู่ระบบสำเร็จ! 🎉',
        login_error: 'เข้าสู่ระบบล้มเหลว กรุณาลองอีกครั้ง',

        // Settings
        language: 'ภาษา',
        search: 'ค้นหา',
        shortcuts: 'ปุ่มลัด',
        changed_to: 'เปลี่ยนเป็นภาษาไทยแล้ว',
        theme: 'ธีม',
        dark: 'มืด',
        light: 'สว่าง',
        loading_label: 'กำลังโหลด...',
        show_hidden_outfits: 'แสดงรายการที่ซ่อน',
        sample_badge: 'ตัวอย่าง',
        tried_badge: 'ลองแล้ว',
        add_to_collection: 'เพิ่มในคอลเลกชัน',

        // Gems packages
        starter_pack: 'แพ็คเริ่มต้น',
        pro_pack: 'แพ็คโปร',
        premium_pack: 'แพ็คพรีเมียม',
        popular: 'ยอดนิยม',
        best_value: 'คุ้มค่าที่สุด',
        payment_note: 'ชำระเงินปลอดภัยผ่าน Polar.sh',

        // User models
        my_photos: 'รูปของฉัน',
        add_photo: 'เพิ่มรูป',
        set_default: 'ตั้งเป็นค่าเริ่มต้น',
        photo_added: 'เพิ่มรูปแล้ว',
        photo_deleted: 'ลบรูปแล้ว',
        default_set: 'ตั้งเป็นรูปเริ่มต้นแล้ว',

        // Clothing history
        clothing_selected: 'เลือกเสื้อผ้าแล้ว',
        clothing_saved: 'บันทึกลงคอลเลกชันแล้ว!',
        quick_try: 'ลองเร็ว',
        has_product_link: 'มีลิงก์สินค้า',

        // Popups
        popup_opened: 'เปิดป็อปอัพแล้ว',
        popup_closed: 'ปิดป็อปอัพแล้ว',
        result_saved: 'บันทึกผลลัพธ์แล้ว!',
        copied_to_clipboard: 'คัดลอกแล้ว! วางใน LINE ได้เลย',
        could_not_copy: 'ไม่สามารถคัดลอกได้',

        // Time
        just_now: 'เมื่อกี้',
        minutes_ago: '{count} นาทีที่แล้ว',
        hours_ago: '{count} ชั่วโมงที่แล้ว',
        days_ago: '{count} วันที่แล้ว',
        weeks_ago: '{count} สัปดาห์ที่แล้ว',
        months_ago: '{count} เดือนที่แล้ว',
        image_unstable_title: 'รูปนี้ยังแสดงผลได้ไม่เสถียร',
        image_unstable_description: 'Fitly พบองค์ประกอบรูปแล้ว แต่แถบด้านข้างไม่สามารถโหลดรูปจริงได้ เว็บไซต์นี้อาจบล็อกลิงก์รูปโดยตรง หรือสลับรูปด้วยระบบซูม/สไลด์ ใช้ "เลือกพื้นที่บนหน้า" เพื่อจับเฉพาะส่วนที่คุณเห็น',
        image_unstable_warning: 'เพิ่มรูปแล้ว แต่ถ้าพรีวิวมีปัญหา ให้ใช้การเลือกพื้นที่เพื่อได้รูปที่เสถียรกว่า',
        image_confirmation_failed: 'ไม่สามารถยืนยันรูปนี้ได้ โปรดใช้การเลือกพื้นที่แทน',
        lightbox: {
            zoom_in: 'ซูมเข้า',
            zoom_out: 'ซูมออก',
            reset: 'รีเซ็ตการซูม',
            download: 'ดาวน์โหลดรูป',
            close: 'ปิด (Esc)',
        },
        cannot_select: {
            protected_title: 'ไม่สามารถเลือกรูปบนหน้านี้ได้',
            protected_description: 'นี่คือหน้าระบบที่ถูกป้องกัน โปรดเปิดเว็บไซต์ช้อปปิ้งเพื่อทดลองสวม',
            script_title: 'ไม่สามารถเริ่มการเลือกรูปได้',
            script_description: 'เว็บไซต์นี้อาจบล็อกส่วนขยายอยู่',
            paste_now: 'วาง URL ตอนนี้',
        },

        // Hover Button (Content Script)
        hover_btn: {
            try_on: 'ลองสวม',
            add_wardrobe: 'ตู้เสื้อผ้า',
            loading: 'กำลังเปิด...',
            adding: 'กำลังเพิ่ม...',
            added: 'เพิ่มแล้ว!',
            tooltip_try: 'ลองสวมด้วย Fitly',
            tooltip_wardrobe: 'เพิ่มในตู้เสื้อผ้า Fitly',
        },
    };
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : self));
