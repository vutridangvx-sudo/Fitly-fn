import fs from 'fs';
import path from 'path';

const projectPath = '/Users/adm/Desktop/project/VietTruyen';
const enPath = path.join(projectPath, 'src/lib/i18n/translations_en.ts');
const viPath = path.join(projectPath, 'src/lib/i18n/translations_vi.ts');
const zhPath = path.join(projectPath, 'src/lib/i18n/translations_zh.ts');
const studioPath = path.join(projectPath, 'src/components/pages/StudioPage.tsx');
const typesPath = path.join(projectPath, 'src/lib/i18n/types.ts');

function renameFoundation(filePath) {
  let content = fs.readFileSync(filePath, 'utf8');
  // I need to rename the new foundation: { block
  // But wait, it's easier to just do a string replace of `    foundation: {` which is the start of the injected block
  content = content.replace(/    foundation: \{/g, '    foundationPanel: {');
  fs.writeFileSync(filePath, content, 'utf8');
}

renameFoundation(enPath);
renameFoundation(viPath);
renameFoundation(zhPath);

// Update StudioPage.tsx
let studio = fs.readFileSync(studioPath, 'utf8');
studio = studio.replace(/studio\.foundation\./g, 'studio.foundationPanel.');
fs.writeFileSync(studioPath, studio, 'utf8');

// Update types.ts
let types = fs.readFileSync(typesPath, 'utf8');

const additionalTypes = `
    statusLabel: {
      complete: string;
      ready: string;
      attention: string;
      notUpdated: string;
      draft: string;
      revised: string;
      locked: string;
      emptyDraft: string;
    };
    labels: {
      protagonist: string;
      activeProfiles: string;
      noCharacters: string;
      world: string;
      infoClusters: string;
      worldEmpty: string;
      outline: string;
      outlineBlocks: string;
      noOutline: string;
      charactersCount: string;
      chapterPrefix: string;
      workflow: string;
      milestonesLocked: string;
      monthlyTokens: string;
      remainingTokens: string;
    };
    metrics2: {
      drafts: string;
      latestMilestone: string;
      noChaptersWritten: string;
      operational: string;
      aiReady: string;
      aiMissing: string;
      noGenre: string;
      foundationSolid: string;
      foundationPillars: string;
      chaptersAvailable: string;
      noDrafts: string;
    };
    actions: {
      openWriter: string;
      lockIdea: string;
      nextItem: string;
      preparePublish: string;
      submitReview: string;
    };
    ai: {
      model: string;
      notConfigured: string;
      tokensRemaining: string;
      polishedChapters: string;
      lastUpdate: string;
      none: string;
    };
    manuscript: {
      noManuscript: string;
      startAnchor: string;
      noContent: string;
      noReviewDraft: string;
      foundationHint: string;
      summaryPlaceholder: string;
    };
    suggestions: {
      nextPoint: string;
      continueOrReview: string;
      createFirstChapter: string;
      actionTitle: string;
    };
    foundationPanel: {
      title: string;
      desc: string;
      sufficient: string;
      lacking: string;
      noLogline: string;
      noTone: string;
      noEndgame: string;
    };
    roadmap: {
      title: string;
      desc: string;
    };
    assistant: {
      title: string;
    };`;

if (!types.includes('statusLabel: {')) {
    types = types.replace(/(studio:\s*{[\s\S]*?)(metrics:)/, `$1${additionalTypes}\n    $2`);
    fs.writeFileSync(typesPath, types, 'utf8');
}

console.log('Fixed types and translations');
