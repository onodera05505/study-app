import { sql } from 'drizzle-orm'
import { check, foreignKey, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

const now = sql`(unixepoch())`

export const syllabusItems = sqliteTable(
  'syllabus_items',
  {
    id: integer('id').primaryKey(),
    name: text('name').notNull(),
    field: text('field').notNull(),
    majorNo: integer('major_no').notNull(),
    major: text('major').notNull(),
    middleNo: integer('middle_no').notNull(),
    middle: text('middle').notNull(),
  },
  (t) => [index('idx_syllabus_field').on(t.field, t.id)],
)

export const topics = sqliteTable(
  'topics',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    term: text('term').notNull(),
    subtitle: text('subtitle'),
    syllabusItemId: integer('syllabus_item_id')
      .notNull()
      .references(() => syllabusItems.id),
    isNew: integer('is_new', { mode: 'boolean' }).notNull().default(false),
    explanation: text('explanation'),
    detail: text('detail'),
    questionCount: integer('question_count').notNull().default(0),
    sortOrder: integer('sort_order'),
    round: text('round'),
    roundLabel: text('round_label'),
    tier: integer('tier'),
    createdAt: integer('created_at').notNull().default(now),
    updatedAt: integer('updated_at').notNull().default(now),
  },
  (t) => [
    uniqueIndex('uq_topic_term').on(t.syllabusItemId, t.term),
    index('idx_topic_freq').on(t.questionCount),
  ],
)

export const unitPlans = sqliteTable(
  'unit_plans',
  {
    middleNo: integer('middle_no').primaryKey(),
    overview: text('overview').notNull(),
  },
  (t) => [check('ck_unit_plans_overview_not_empty', sql`${t.overview} <> ''`)],
)

export const unitGroups = sqliteTable(
  'unit_groups',
  {
    middleNo: integer('middle_no')
      .notNull()
      .references(() => unitPlans.middleNo, { onDelete: 'cascade' }),
    groupNo: integer('group_no').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.middleNo, t.groupNo] }),
    check('ck_unit_groups_group_no_positive', sql`${t.groupNo} >= 1`),
    check('ck_unit_groups_name_not_empty', sql`${t.name} <> ''`),
    check('ck_unit_groups_description_not_empty', sql`${t.description} <> ''`),
  ],
)

export const unitGroupTopics = sqliteTable(
  'unit_group_topics',
  {
    topicId: integer('topic_id')
      .primaryKey()
      .references(() => topics.id, { onDelete: 'cascade' }),
    middleNo: integer('middle_no').notNull(),
    groupNo: integer('group_no').notNull(),
    position: integer('position').notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.middleNo, t.groupNo],
      foreignColumns: [unitGroups.middleNo, unitGroups.groupNo],
    }).onDelete('cascade'),
    uniqueIndex('uq_unit_group_topics_position').on(t.middleNo, t.groupNo, t.position),
    check('ck_unit_group_topics_position_positive', sql`${t.position} >= 1`),
  ],
)

export const topicPrerequisites = sqliteTable(
  'topic_prerequisites',
  {
    topicId: integer('topic_id')
      .notNull()
      .references(() => topics.id, { onDelete: 'cascade' }),
    prerequisiteTopicId: integer('prerequisite_topic_id')
      .notNull()
      .references(() => topics.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.topicId, t.prerequisiteTopicId] }),
    uniqueIndex('uq_topic_prerequisites_position').on(t.topicId, t.position),
    check('ck_topic_prerequisites_position_positive', sql`${t.position} >= 1`),
    check('ck_topic_prerequisites_not_self', sql`${t.topicId} <> ${t.prerequisiteTopicId}`),
  ],
)

export const pastQuestions = sqliteTable(
  'past_questions',
  {
    id: text('id').primaryKey(),
    exam: text('exam').notNull(),
    examLabel: text('exam_label').notNull(),
    number: integer('number').notNull(),
    text: text('text').notNull(),
    choices: text('choices').notNull(),
    answer: text('answer').notNull(),
    hasFigure: integer('has_figure', { mode: 'boolean' }).notNull().default(false),
    figureDescription: text('figure_description'),
    figureImage: text('figure_image'),
    citation: text('citation').notNull(),
    modified: integer('modified', { mode: 'boolean' }).notNull().default(false),
    contentKey: text('content_key'),
  },
  (t) => [
    uniqueIndex('uq_question_exam_number').on(t.exam, t.number),
    index('idx_question_exam').on(t.exam, t.number),
    index('idx_question_content').on(t.contentKey),
  ],
)

export const topicQuestions = sqliteTable(
  'topic_questions',
  {
    topicId: integer('topic_id')
      .notNull()
      .references(() => topics.id, { onDelete: 'cascade' }),
    questionId: text('question_id')
      .notNull()
      .references(() => pastQuestions.id, { onDelete: 'cascade' }),
    isPrimary: integer('is_primary', { mode: 'boolean' }).notNull().default(true),
  },
  (t) => [
    primaryKey({ columns: [t.topicId, t.questionId] }),
    index('idx_tq_question').on(t.questionId),
  ],
)

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    passwordHash: text('password_hash').notNull(),
    role: text('role').notNull().default('MEMBER'),
    createdAt: integer('created_at').notNull().default(now),
  },
  (t) => [uniqueIndex('uq_user_email').on(t.email)],
)

export const progress = sqliteTable(
  'progress',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    topicId: integer('topic_id')
      .notNull()
      .references(() => topics.id, { onDelete: 'cascade' }),
    status: integer('status').notNull().default(1),
    updatedAt: integer('updated_at').notNull().default(now),
  },
  (t) => [primaryKey({ columns: [t.userId, t.topicId] })],
)

export const dailyVisits = sqliteTable(
  'daily_visits',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    day: text('day').notNull(),
    createdAt: integer('created_at').notNull().default(now),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] })],
)

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    status: text('status').notNull(),
    sourceExam: text('source_exam'),
    scopeLabel: text('scope_label').notNull(),
    timeLimitSec: integer('time_limit_sec'),
    questionCount: integer('question_count').notNull(),
    correctCount: integer('correct_count'),
    startedAt: integer('started_at').notNull().default(now),
    finishedAt: integer('finished_at'),
  },
  (t) => [
    index('idx_session_user_status').on(t.userId, t.status, t.startedAt),
    check('ck_sessions_scope_label_not_empty', sql`${t.scopeLabel} <> ''`),
  ],
)

export const sessionQuestions = sqliteTable(
  'session_questions',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    questionId: text('question_id')
      .notNull()
      .references(() => pastQuestions.id),
    idx: integer('idx').notNull(),
    snapshot: text('snapshot').notNull(),
    userAnswer: text('user_answer'),
    result: integer('result').notNull().default(0),
    answeredAt: integer('answered_at'),
  },
  (t) => [
    uniqueIndex('uq_sq_session_idx').on(t.sessionId, t.idx),
    index('idx_sq_progress').on(t.sessionId, t.result, t.idx),
  ],
)

export const appSettings = sqliteTable('app_settings', {
  id: text('id').primaryKey(),
  drillSize: integer('drill_size').notNull().default(10),
  mockSize: integer('mock_size').notNull().default(100),
  mockTimeLimitSec: integer('mock_time_limit_sec').notNull().default(7200),
  passOverallPct: integer('pass_overall_pct').notNull().default(60),
  passFieldPct: integer('pass_field_pct').notNull().default(30),
  masteredStreak: integer('mastered_streak').notNull().default(3),
  updatedAt: integer('updated_at').notNull().default(now),
})

export const questionExplanations = sqliteTable('question_explanations', {
  contentKey: text('content_key').primaryKey(),
  correctReason: text('correct_reason').notNull(),
  choicesJson: text('choices_json').notNull(),
  updatedAt: text('updated_at'),
})

export const glossary = sqliteTable(
  'glossary',
  {
    term: text('term').primaryKey(),
    brief: text('brief').notNull(),
    topicId: integer('topic_id'),
  },
  (t) => [index('idx_glossary_topic').on(t.topicId)],
)

export const feedback = sqliteTable(
  'feedback',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    kind: text('kind').notNull().default('text'),
    page: text('page'),
    topicId: integer('topic_id'),
    questionId: text('question_id'),
    body: text('body').notNull(),
    status: text('status').notNull().default('new'),
    note: text('note'),
    createdAt: integer('created_at').notNull().default(now),
    handledAt: integer('handled_at'),
  },
  (t) => [index('idx_feedback_status').on(t.status, t.createdAt)],
)

export const pmCases = sqliteTable(
  'pm_cases',
  {
    id: text('id').primaryKey(),
    exam: text('exam').notNull(),
    examLabel: text('exam_label').notNull(),
    number: integer('number').notNull(),
    field: text('field').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    citation: text('citation').notNull(),
    modified: integer('modified', { mode: 'boolean' }).notNull().default(false),
    retired: integer('retired', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [index('idx_pm_cases_field').on(t.field, t.exam)],
)

export const pmCaseFigures = sqliteTable(
  'pm_case_figures',
  {
    caseId: text('case_id')
      .notNull()
      .references(() => pmCases.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    label: text('label').notNull(),
    position: integer('position').notNull(),
    image: text('image'),
    tableMd: text('table_md'),
    description: text('description').notNull(),
  },
  (t) => [primaryKey({ columns: [t.caseId, t.id] })],
)

export const pmItems = sqliteTable(
  'pm_items',
  {
    id: text('id').primaryKey(),
    caseId: text('case_id')
      .notNull()
      .references(() => pmCases.id),
    parentId: text('parent_id'),
    level: integer('level').notNull(),
    label: text('label').notNull(),
    position: integer('position').notNull(),
    prompt: text('prompt'),
    answerForm: text('answer_form'),
    charLimit: integer('char_limit'),
    choicesJson: text('choices_json'),
    choose: text('choose').notNull().default('one'),
    answerExample: text('answer_example'),
    answerAltsJson: text('answer_alts_json'),
    answerNote: text('answer_note'),
    retired: integer('retired', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [
    foreignKey({ columns: [t.parentId], foreignColumns: [t.id] }),
    index('idx_pm_items_case').on(t.caseId, t.position),
  ],
)

export const pmCaseReviews = sqliteTable('pm_case_reviews', {
  caseId: text('case_id')
    .primaryKey()
    .references(() => pmCases.id, { onDelete: 'cascade' }),
  intent: text('intent').notNull(),
  review: text('review'),
  source: text('source').notNull(),
})

export const pmExplanations = sqliteTable('pm_explanations', {
  itemId: text('item_id')
    .primaryKey()
    .references(() => pmItems.id, { onDelete: 'cascade' }),
  whereToReadJson: text('where_to_read_json').notNull(),
  reasoning: text('reasoning').notNull(),
  pointsJson: text('points_json').notNull(),
  pitfallsJson: text('pitfalls_json').notNull(),
})

export const pmItemTopics = sqliteTable(
  'pm_item_topics',
  {
    itemId: text('item_id')
      .notNull()
      .references(() => pmItems.id, { onDelete: 'cascade' }),
    topicId: integer('topic_id')
      .notNull()
      .references(() => topics.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.topicId] }), index('idx_pm_item_topics_topic').on(t.topicId)],
)

export const pmGuides = sqliteTable('pm_guides', {
  field: text('field').primaryKey(),
  overview: text('overview').notNull(),
  body: text('body').notNull(),
})

export const pmAttempts = sqliteTable(
  'pm_attempts',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    caseId: text('case_id')
      .notNull()
      .references(() => pmCases.id),
    status: text('status').notNull(),
    startedAt: integer('started_at').notNull().default(now),
    savedAt: integer('saved_at'),
    revealedAt: integer('revealed_at'),
    scoredAt: integer('scored_at'),
  },
  (t) => [
    index('idx_pm_attempts_user').on(t.userId, t.startedAt),
    uniqueIndex('uq_pm_attempts_open').on(t.userId, t.caseId).where(sql`status <> 'scored'`),
  ],
)

export const pmAttemptAnswers = sqliteTable(
  'pm_attempt_answers',
  {
    attemptId: text('attempt_id')
      .notNull()
      .references(() => pmAttempts.id, { onDelete: 'cascade' }),
    itemId: text('item_id')
      .notNull()
      .references(() => pmItems.id),
    answerText: text('answer_text').notNull().default(''),
    answerExample: text('answer_example'),
    answerAltsJson: text('answer_alts_json'),
    answerNote: text('answer_note'),
    pointsJson: text('points_json'),
    selfScore: integer('self_score'),
    pointsCheckedJson: text('points_checked_json'),
  },
  (t) => [primaryKey({ columns: [t.attemptId, t.itemId] })],
)
