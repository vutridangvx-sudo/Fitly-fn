import fs from 'fs';
import path from 'path';

const projectPath = '/Users/adm/Desktop/project/VietTruyen';
const enPath = path.join(projectPath, 'src/lib/i18n/translations_en.ts');
const viPath = path.join(projectPath, 'src/lib/i18n/translations_vi.ts');
const zhPath = path.join(projectPath, 'src/lib/i18n/translations_zh.ts');
const studioPath = path.join(projectPath, 'src/components/pages/StudioPage.tsx');

function injectTranslation(filePath, lang) {
  let content = fs.readFileSync(filePath, 'utf8');
  
  const injectCode = `
    statusLabel: {
      complete: '${lang === 'vi' ? 'Hoàn tất' : lang === 'en' ? 'Complete' : '完成'}',
      ready: '${lang === 'vi' ? 'Sẵn sàng' : lang === 'en' ? 'Ready' : '就绪'}',
      attention: '${lang === 'vi' ? 'Cần bổ sung' : lang === 'en' ? 'Needs action' : '需要补充'}',
      notUpdated: '${lang === 'vi' ? 'Chưa cập nhật' : lang === 'en' ? 'Not updated' : '未更新'}',
      draft: '${lang === 'vi' ? 'Đang ở dạng nháp' : lang === 'en' ? 'In draft' : '草稿状态'}',
      revised: '${lang === 'vi' ? 'Đã qua chỉnh sửa' : lang === 'en' ? 'Revised' : '已修改'}',
      locked: '${lang === 'vi' ? 'Đã khóa bản cuối' : lang === 'en' ? 'Final locked' : '已锁定最终版'}',
      emptyDraft: '${lang === 'vi' ? 'Bản thảo trống' : lang === 'en' ? 'Empty manuscript' : '空白手稿'}',
    },
    labels: {
      protagonist: '${lang === 'vi' ? 'Nhân vật chính' : lang === 'en' ? 'Protagonist' : '主角'}',
      activeProfiles: '${lang === 'vi' ? 'hồ sơ đang hoạt động' : lang === 'en' ? 'active profiles' : '活跃档案'}',
      noCharacters: '${lang === 'vi' ? 'Chưa có tuyến nhân vật nào được khóa.' : lang === 'en' ? 'No character arcs locked yet.' : '尚未锁定角色剧情。'}',
      world: '${lang === 'vi' ? 'Thế giới truyện' : lang === 'en' ? 'Story world' : '故事世界'}',
      infoClusters: '${lang === 'vi' ? 'cụm thông tin đã được dựng' : lang === 'en' ? 'info clusters built' : '个信息集群已建立'}',
      worldEmpty: '${lang === 'vi' ? 'Địa lý, luật vận hành và phe phái vẫn đang trống.' : lang === 'en' ? 'Geography, rules, and factions are still empty.' : '地理、规则和派系仍然为空。'}',
      outline: '${lang === 'vi' ? 'Dàn ý triển khai' : lang === 'en' ? 'Execution outline' : '执行大纲'}',
      outlineBlocks: '${lang === 'vi' ? 'mảng nội dung đã có' : lang === 'en' ? 'content blocks available' : '个可用内容块'}',
      noOutline: '${lang === 'vi' ? 'Chưa có khung dàn ý để neo nhịp truyện.' : lang === 'en' ? 'No outline framework to anchor pacing.' : '没有大纲框架来锚定节奏。'}',
      charactersCount: '${lang === 'vi' ? 'ký tự' : lang === 'en' ? 'characters' : '字符'}',
      chapterPrefix: '${lang === 'vi' ? 'Chương' : lang === 'en' ? 'Chapter' : '第'}',
      workflow: '${lang === 'vi' ? 'workflow' : lang === 'en' ? 'workflow' : '工作流程'}',
      milestonesLocked: '${lang === 'vi' ? 'chặng đã chốt' : lang === 'en' ? 'milestones locked' : '个里程碑已锁定'}',
      monthlyTokens: '${lang === 'vi' ? 'token tháng' : lang === 'en' ? 'monthly tokens' : '每月代币'}',
      remainingTokens: '${lang === 'vi' ? 'Còn {count} token khả dụng' : lang === 'en' ? '{count} tokens remaining' : '剩余 {count} 个代币'}',
    },
    metrics2: {
      drafts: '${lang === 'vi' ? 'bản nháp' : lang === 'en' ? 'drafts' : '草稿'}',
      latestMilestone: '${lang === 'vi' ? 'đang là mốc gần nhất' : lang === 'en' ? 'is the latest milestone' : '是最新里程碑'}',
      noChaptersWritten: '${lang === 'vi' ? 'Chưa có chương nào được viết' : lang === 'en' ? 'No chapters written yet' : '尚未编写任何章节'}',
      operational: '${lang === 'vi' ? 'vận hành' : lang === 'en' ? 'operational' : '运行中'}',
      aiReady: '${lang === 'vi' ? 'AI đã sẵn sàng' : lang === 'en' ? 'AI is ready' : 'AI已就绪'}',
      aiMissing: '${lang === 'vi' ? 'Thiếu cấu hình AI' : lang === 'en' ? 'Missing AI config' : '缺少AI配置'}',
      noGenre: '${lang === 'vi' ? 'Chưa chọn thể loại' : lang === 'en' ? 'No genre selected' : '未选择类型'}',
      foundationSolid: '${lang === 'vi' ? 'Nền móng đủ dày' : lang === 'en' ? 'Solid foundation' : '坚实基础'}',
      foundationPillars: '${lang === 'vi' ? 'trụ nền' : lang === 'en' ? 'foundation pillars' : '个基础支柱'}',
      chaptersAvailable: '${lang === 'vi' ? 'chương hiện có' : lang === 'en' ? 'chapters available' : '个现有章节'}',
      noDrafts: '${lang === 'vi' ? 'Chưa có bản nháp' : lang === 'en' ? 'No drafts yet' : '尚无草稿'}',
    },
    actions: {
      openWriter: '${lang === 'vi' ? 'Mở bàn viết' : lang === 'en' ? 'Open writer' : '打开写作台'}',
      lockIdea: '${lang === 'vi' ? 'Khoá ý tưởng' : lang === 'en' ? 'Lock idea' : '锁定创意'}',
      nextItem: '${lang === 'vi' ? 'Hạng mục nên xử lý tiếp' : lang === 'en' ? 'Next item to process' : '下一步建议操作'}',
      preparePublish: '${lang === 'vi' ? 'Chuẩn bị xuất bản' : lang === 'en' ? 'Prepare to publish' : '准备发布'}',
      submitReview: '${lang === 'vi' ? 'Đưa vào review' : lang === 'en' ? 'Submit for review' : '提交审核'}',
    },
    ai: {
      model: '${lang === 'vi' ? 'Mô hình AI' : lang === 'en' ? 'AI Model' : 'AI模型'}',
      notConfigured: '${lang === 'vi' ? 'Chưa cấu hình' : lang === 'en' ? 'Not configured' : '未配置'}',
      tokensRemaining: '${lang === 'vi' ? 'Token còn lại' : lang === 'en' ? 'Tokens remaining' : '剩余代币'}',
      polishedChapters: '${lang === 'vi' ? 'Chương đã polish' : lang === 'en' ? 'Polished chapters' : '已打磨章节'}',
      lastUpdate: '${lang === 'vi' ? 'Bản cập nhật gần nhất' : lang === 'en' ? 'Last update' : '最后更新'}',
      none: '${lang === 'vi' ? 'Chưa có' : lang === 'en' ? 'None' : '无'}',
    },
    manuscript: {
      noManuscript: '${lang === 'vi' ? 'Chưa có bản thảo nào được mở' : lang === 'en' ? 'No manuscript opened yet' : '尚未打开任何手稿'}',
      startAnchor: '${lang === 'vi' ? 'Khởi động chương đầu tiên để tạo một điểm neo cho vòng brainstorm, review và xuất bản.' : lang === 'en' ? 'Start the first chapter to create an anchor for brainstorm, review, and publishing.' : '开始第一章，为头脑风暴、审查和发布循环创建锚点。'}',
      noContent: '${lang === 'vi' ? 'Chương này chưa có nội dung hiển thị.' : lang === 'en' ? 'This chapter has no content to display.' : '本章暂无内容显示。'}',
      noReviewDraft: '${lang === 'vi' ? 'Chưa có bản thảo để đọc lại' : lang === 'en' ? 'No manuscript to review yet' : '暂无手稿可供审阅'}',
      foundationHint: '${lang === 'vi' ? 'Mọi tín hiệu nền móng đang nằm sẵn ở panel bên phải. Khi đã có ý tưởng hoặc dàn ý, hãy mở trình viết để tạo chương đầu tiên và đưa hệ thống vào nhịp.' : lang === 'en' ? 'All foundation signals are ready in the right panel. Once you have an idea or outline, open the writer to create the first chapter and get the system into rhythm.' : '所有基础信号均在右侧面板中准备就绪。有了想法或大纲后，打开写作台创建第一章，让系统进入节奏。'}',
      summaryPlaceholder: '${lang === 'vi' ? 'Ghim lại trục nhân vật, xung đột và lộ trình triển khai để bắt đầu chu kỳ viết ổn định.' : lang === 'en' ? 'Anchor character arcs, conflicts, and roadmap to start a stable writing cycle.' : '锁定角色弧、冲突和路线图，以启动稳定的写作循环。'}',
    },
    suggestions: {
      nextPoint: '${lang === 'vi' ? 'điểm nối tiếp theo' : lang === 'en' ? 'next connection point' : '下一个连接点'}',
      continueOrReview: '${lang === 'vi' ? 'Tiếp tục viết hoặc chuyển sang review để khóa nhịp và độ căng của chương.' : lang === 'en' ? 'Continue writing or switch to review to lock chapter pacing and tension.' : '继续写作或切换到审阅以锁定章节节奏和张力。'}',
      createFirstChapter: '${lang === 'vi' ? 'Tạo chương đầu tiên để bắt đầu vòng lặp viết và phản hồi.' : lang === 'en' ? 'Create the first chapter to start the write and feedback loop.' : '创建第一章以开始写作和反馈循环。'}',
      actionTitle: '${lang === 'vi' ? 'gợi ý hành động' : lang === 'en' ? 'action suggestions' : '操作建议'}',
    },
    foundation: {
      title: '${lang === 'vi' ? 'Nền móng dự án' : lang === 'en' ? 'Project foundation' : '项目基础'}',
      desc: '${lang === 'vi' ? 'Ba trục dưới đây quyết định xem project đã đủ chắc để viết liên tục hay vẫn cần bổ sung.' : lang === 'en' ? 'The three axes below determine if the project is solid enough to write continuously or needs more.' : '以下三个轴决定了项目是否足够坚实可以持续写作，还是需要补充。'}',
      sufficient: '${lang === 'vi' ? 'Đủ' : lang === 'en' ? 'Sufficient' : '充足'}',
      lacking: '${lang === 'vi' ? 'Thiếu' : lang === 'en' ? 'Lacking' : '缺乏'}',
      noLogline: '${lang === 'vi' ? 'Chưa chốt một câu tóm lược chính.' : lang === 'en' ? 'Main summary sentence not finalized.' : '主旨句尚未最终确定。'}',
      noTone: '${lang === 'vi' ? 'Chưa xác định tông chủ đạo.' : lang === 'en' ? 'Main tone not determined.' : '未确定主基调。'}',
      noEndgame: '${lang === 'vi' ? 'Chưa khóa trạng thái kết cục.' : lang === 'en' ? 'Endgame state not locked.' : '结局状态未锁定。'}',
    },
    roadmap: {
      title: '${lang === 'vi' ? 'Lộ trình từ ý tưởng đến xuất bản' : lang === 'en' ? 'Roadmap from idea to publish' : '从创意到发布的路线图'}',
      desc: '${lang === 'vi' ? 'Thay vì bốn card nhỏ tách rời, toàn bộ quy trình được gom vào một đường ray duy nhất để bạn thấy ngay phần nào đang chặn tiến độ.' : lang === 'en' ? 'Instead of four separate cards, the entire process is unified into one track to quickly spot blockers.' : '整个流程合并为一条轨道，而不是四张独立卡片，以便快速发现进度阻碍。'}',
    },
    assistant: {
      title: '${lang === 'vi' ? 'Bàn cộng tác AI' : lang === 'en' ? 'AI Collaboration Desk' : 'AI协作桌'}',
    },`;

  if (!content.includes('statusLabel: {')) {
    content = content.replace(/(studio:\s*{[\s\S]*?)(metrics:)/, `$1${injectCode}\n    $2`);
    fs.writeFileSync(filePath, content, 'utf8');
  }
}

injectTranslation(enPath, 'en');
injectTranslation(viPath, 'vi');
injectTranslation(zhPath, 'zh');
console.log('Translations injected.');

let studio = fs.readFileSync(studioPath, 'utf8');

const replacements = [
  ["return 'Hoàn tất';", "return t('studio.statusLabel.complete');"],
  ["return 'Sẵn sàng';", "return t('studio.statusLabel.ready');"],
  ["return 'Cần bổ sung';", "return t('studio.statusLabel.attention');"],
  ["if (!value) return 'Chưa cập nhật';", "if (!value) return t('studio.statusLabel.notUpdated');"],
  ["if (Number.isNaN(parsed.getTime())) return 'Chưa cập nhật';", "if (Number.isNaN(parsed.getTime())) return t('studio.statusLabel.notUpdated');"],
  ["'Chương này chưa có nội dung hiển thị.'", "t('studio.manuscript.noContent')"],
  ["'Bản thảo trống'", "t('studio.statusLabel.emptyDraft')"],
  ["'Ghim lại trục nhân vật, xung đột và lộ trình triển khai để bắt đầu chu kỳ viết ổn định.'", "t('studio.manuscript.summaryPlaceholder')"],
  ["label: 'Nhân vật chính',", "label: t('studio.labels.protagonist'),"],
  ["\`${project.characters.length} hồ sơ đang hoạt động\`", "\`${project.characters.length} ${t('studio.labels.activeProfiles')}\`"],
  ["'Chưa có tuyến nhân vật nào được khóa.'", "t('studio.labels.noCharacters')"],
  ["label: 'Thế giới truyện',", "label: t('studio.labels.world'),"],
  ["\`${worldScore}/3 cụm thông tin đã được dựng\`", "\`${worldScore}/3 ${t('studio.labels.infoClusters')}\`"],
  ["'Địa lý, luật vận hành và phe phái vẫn đang trống.'", "t('studio.labels.worldEmpty')"],
  ["label: 'Dàn ý triển khai',", "label: t('studio.labels.outline'),"],
  ["\`${project.outline.length || project.masterOutline?.volumes.length || 1} mảng nội dung đã có\`", "\`${project.outline.length || project.masterOutline?.volumes.length || 1} ${t('studio.labels.outlineBlocks')}\`"],
  ["'Chưa có khung dàn ý để neo nhịp truyện.'", "t('studio.labels.noOutline')"],
  ["label: 'workflow',", "label: t('studio.labels.workflow'),"],
  ["\`${workflow.completedCount}/${workflow.totalCount} chặng đã chốt\`", "\`${workflow.completedCount}/${workflow.totalCount} ${t('studio.labels.milestonesLocked')}\`"],
  ["label: 'bản nháp',", "label: t('studio.metrics2.drafts'),"],
  ["\`${chapterBadge} đang là mốc gần nhất\`", "\`${chapterBadge} ${t('studio.metrics2.latestMilestone')}\`"],
  ["'Chưa có chương nào được viết'", "t('studio.metrics2.noChaptersWritten')"],
  ["label: 'token tháng',", "label: t('studio.labels.monthlyTokens'),"],
  ["\`Còn ${remainingTokens.toLocaleString('vi-VN')} token khả dụng\`", "t('studio.labels.remainingTokens').replace('{count}', remainingTokens.toLocaleString('vi-VN'))"],
  ["{workflow.progressPercent}% vận hành", "{workflow.progressPercent}% {t('studio.metrics2.operational')}"],
  ["{aiConfigured ? 'AI đã sẵn sàng' : 'Thiếu cấu hình AI'}", "{aiConfigured ? t('studio.metrics2.aiReady') : t('studio.metrics2.aiMissing')}"],
  ["{project.genre || 'Chưa chọn thể loại'}", "{project.genre || t('studio.metrics2.noGenre')}"],
  ["{workflow.foundationReady ? 'Nền móng đủ dày' : `${workflow.foundationScore}/3 trụ nền`}", "{workflow.foundationReady ? t('studio.metrics2.foundationSolid') : `${workflow.foundationScore}/3 ${t('studio.metrics2.foundationPillars')}`}"],
  ["{workflow.hasDraft ? `${project.chapters.length} chương hiện có` : 'Chưa có bản nháp'}", "{workflow.hasDraft ? `${project.chapters.length} ${t('studio.metrics2.chaptersAvailable')}` : t('studio.metrics2.noDrafts')}"],
  ["{workflow.hasDraft ? 'Mở bàn viết' : 'Khoá ý tưởng'}", "{workflow.hasDraft ? t('studio.actions.openWriter') : t('studio.actions.lockIdea')}"],
  ["Hạng mục nên xử lý tiếp", "{t('studio.actions.nextItem')}"],
  ["Mô hình AI", "{t('studio.ai.model')}"],
  ["{aiConfigured ? aiModelLabel : 'Chưa cấu hình'}", "{aiConfigured ? aiModelLabel : t('studio.ai.notConfigured')}"],
  ["Token còn lại", "{t('studio.ai.tokensRemaining')}"],
  ["Chương đã polish", "{t('studio.ai.polishedChapters')}"],
  ["Bản cập nhật gần nhất", "{t('studio.ai.lastUpdate')}"],
  ["{latestChapter ? formatStamp(latestChapter.updatedAt) : 'Chưa có'}", "{latestChapter ? formatStamp(latestChapter.updatedAt, t) : t('studio.ai.none')}"],
  ["{latestChapter ? latestChapter.title : 'Chưa có bản thảo nào được mở'}", "{latestChapter ? latestChapter.title : t('studio.manuscript.noManuscript')}"],
  ["\`${chapterBadge} · ${formatStamp(latestChapter.updatedAt)} · ${countCharacters(latestChapter.content).toLocaleString('vi-VN')} ký tự\`", "\`${chapterBadge} · ${formatStamp(latestChapter.updatedAt, t)} · ${countCharacters(latestChapter.content).toLocaleString('vi-VN')} ${t('studio.labels.charactersCount')}\`"],
  ["'Khởi động chương đầu tiên để tạo một điểm neo cho vòng brainstorm, review và xuất bản.'", "t('studio.manuscript.startAnchor')"],
  ["{latestChapter ? 'Mở bàn viết' : workflow.nextAction.cta}", "{latestChapter ? t('studio.actions.openWriter') : workflow.nextAction.cta}"],
  ["{latestChapter.status === 'draft'\n                        ? 'Đang ở dạng nháp'\n                        : latestChapter.status === 'revised'\n                          ? 'Đã qua chỉnh sửa'\n                          : 'Đã khóa bản cuối'}", "{latestChapter.status === 'draft'\n                        ? t('studio.statusLabel.draft')\n                        : latestChapter.status === 'revised'\n                          ? t('studio.statusLabel.revised')\n                          : t('studio.statusLabel.locked')}"],
  ["điểm nối tiếp theo", "{t('studio.suggestions.nextPoint')}"],
  ["{workflow.hasDraft\n                        ? 'Tiếp tục viết hoặc chuyển sang review để khóa nhịp và độ căng của chương.'\n                        : 'Tạo chương đầu tiên để bắt đầu vòng lặp viết và phản hồi.'}", "{workflow.hasDraft\n                        ? t('studio.suggestions.continueOrReview')\n                        : t('studio.suggestions.createFirstChapter')}"],
  ["gợi ý hành động", "{t('studio.suggestions.actionTitle')}"],
  ["{workflow.polishedCount > 0 ? 'Chuẩn bị xuất bản' : 'Đưa vào review'}", "{workflow.polishedCount > 0 ? t('studio.actions.preparePublish') : t('studio.actions.submitReview')}"],
  ["Chưa có bản thảo để đọc lại", "{t('studio.manuscript.noReviewDraft')}"],
  ["Mọi tín hiệu nền móng đang nằm sẵn ở panel bên phải. Khi đã có ý tưởng hoặc dàn ý, hãy mở trình viết để tạo chương đầu tiên và đưa hệ thống vào nhịp.", "{t('studio.manuscript.foundationHint')}"],
  ["Nền móng dự án", "{t('studio.foundation.title')}"],
  ["Ba trục dưới đây quyết định xem project đã đủ chắc để viết liên tục hay vẫn cần bổ sung.", "{t('studio.foundation.desc')}"],
  ["{item.ready ? 'Đủ' : 'Thiếu'}", "{item.ready ? t('studio.foundation.sufficient') : t('studio.foundation.lacking')}"],
  ["{project.logline || 'Chưa chốt một câu tóm lược chính.'}", "{project.logline || t('studio.foundation.noLogline')}"],
  ["{project.tone || 'Chưa xác định tông chủ đạo.'}", "{project.tone || t('studio.foundation.noTone')}"],
  ["{project.endgame || 'Chưa khóa trạng thái kết cục.'}", "{project.endgame || t('studio.foundation.noEndgame')}"],
  ["Lộ trình từ ý tưởng đến xuất bản", "{t('studio.roadmap.title')}"],
  ["Thay vì bốn card nhỏ tách rời, toàn bộ quy trình được gom vào một đường ray duy nhất để bạn thấy ngay phần nào đang chặn tiến độ.", "{t('studio.roadmap.desc')}"],
  ["Bàn cộng tác AI", "{t('studio.assistant.title')}"],
  ["\`Chương ${latestChapter.sequenceNumber ?? orderedChapters.length}\`", "\`${t('studio.labels.chapterPrefix')} ${latestChapter.sequenceNumber ?? orderedChapters.length}\`"],
];

let changedCount = 0;
for (const [find, replace] of replacements) {
  if (studio.includes(find)) {
    studio = studio.replace(find, replace);
    changedCount++;
  } else {
    console.log("NOT FOUND:", find);
  }
}

// Modify formatStamp signature
if (!studio.includes("const formatStamp = (value?: string, t: any = (k:string)=>k) => {")) {
    studio = studio.replace("const formatStamp = (value?: string) => {", "const formatStamp = (value?: string, t: any = (k:string)=>k) => {");
}

// Add 't' into formatStepState if possible
if (!studio.includes("const formatStepState = (state: StepState, t: any = (k:string)=>k) => {")) {
    studio = studio.replace("const formatStepState = (state: StepState) => {", "const formatStepState = (state: StepState, t: any = (k:string)=>k) => {");
}

studio = studio.replace(/formatStepState\(workflow.nextAction.state\)/g, "formatStepState(workflow.nextAction.state, t)");
studio = studio.replace(/formatStepState\(step.state\)/g, "formatStepState(step.state, t)");

fs.writeFileSync(studioPath, studio, 'utf8');
console.log(`Replaced ${changedCount} items in StudioPage.tsx`);
