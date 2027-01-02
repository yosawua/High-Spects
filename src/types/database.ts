export type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled'

export type SubjectRow = {
  id: string
  owner_id: string
  name: string
  color: string
  created_at: string
}

export type EventRow = {
  id: string
  owner_id: string
  name: string
  starts_at: string
  ends_at: string
  is_all_day: boolean
  parent_event_id: string | null
  created_at: string
}

export type MilestoneRow = {
  id: string
  owner_id: string
  event_id: string
  name: string
  occurs_at: string
  created_at: string
}

export type TaskRow = {
  id: string
  owner_id: string
  name: string
  description: string | null
  due_at: string | null
  subject_id: string | null
  event_id: string | null
  status: TaskStatus
  completed_at: string | null
  created_at: string
}

export type ReminderRow = {
  id: string
  owner_id: string
  task_id: string | null
  milestone_id: string | null
  remind_at: string
  completed_at: string | null
  created_at: string
}

export type ProjectStatus = 'pending' | 'in_progress' | 'completed'

export type ProjectRow = {
  id: string
  owner_id: string
  subject_id: string
  name: string
  description: string | null
  due_at: string | null
  status: ProjectStatus
  created_at: string
  updated_at: string
}

export type ProjectPhaseRow = {
  id: string
  owner_id: string
  project_id: string
  name: string
  due_at: string | null
  status: ProjectStatus
  created_at: string
  updated_at: string
}

export type GoalRow = {
  id: string
  owner_id: string
  name: string
  description: string | null
  due_on: string | null
  created_at: string
  updated_at: string
}

export type GoalStepRow = {
  id: string
  owner_id: string
  goal_id: string
  name: string
  due_on: string | null
  completed: boolean
  created_at: string
  updated_at: string
}

export type WishlistItemRow = {
  id: string
  owner_id: string
  name: string
  price: number | null
  url: string | null
  priority: number
  purchased: boolean
  created_at: string
  updated_at: string
}

export type TaskTimeSessionRow = {
  id: string
  owner_id: string
  task_id: string
  started_at: string
  ended_at: string | null
  created_at: string
}

export type StudyFileRow = {
  id: string
  owner_id: string
  subject_id: string | null
  task_id: string | null
  display_name: string
  object_path: string
  content_type: string
  size_bytes: number
  created_at: string
}

export type ProfileRow = {
  id: string
  theme_id: 'neon-pixel' | 'gris-aqua'
  display_name: string | null
  avatar_path: string | null
  animations_enabled: boolean
  time_zone: string
  created_at: string
  updated_at: string
}

export type NoteRow = {
  id: string
  owner_id: string
  name: string
  description: string
  color: string
  background_opacity: number
  image_path: string | null
  created_at: string
  updated_at: string
}

export type MoneyCategoryType = 'income' | 'expense'

export type MoneyCategoryRow = {
  id: string
  owner_id: string
  name: string
  kind: MoneyCategoryType
  created_at: string
  updated_at: string
}

export type MoneyTransactionRow = {
  id: string
  owner_id: string
  category_id: string
  kind: MoneyCategoryType
  amount: number
  occurred_on: string
  note: string | null
  created_at: string
  updated_at: string
}

export type MonthlyBudgetRow = {
  id: string
  owner_id: string
  category_id: string
  category_kind: 'expense'
  budget_month: string
  amount: number
  created_at: string
  updated_at: string
}

type Table<Row, Insert, Update> = {
  Row: Row
  Insert: Insert
  Update: Update
  Relationships: []
}

export type Database = {
  public: {
    Tables: {
      subjects: Table<
        SubjectRow,
        Pick<SubjectRow, 'name' | 'color'> & Partial<Pick<SubjectRow, 'id' | 'owner_id' | 'created_at'>>,
        Partial<Pick<SubjectRow, 'name' | 'color'>>
      >
      events: Table<
        EventRow,
        Pick<EventRow, 'name' | 'starts_at' | 'ends_at'> &
          Partial<Pick<EventRow, 'id' | 'owner_id' | 'is_all_day' | 'parent_event_id' | 'created_at'>>,
        Partial<Pick<EventRow, 'name' | 'starts_at' | 'ends_at' | 'is_all_day' | 'parent_event_id'>>
      >
      milestones: Table<
        MilestoneRow,
        Pick<MilestoneRow, 'event_id' | 'name' | 'occurs_at'> &
          Partial<Pick<MilestoneRow, 'id' | 'owner_id' | 'created_at'>>,
        Partial<Pick<MilestoneRow, 'event_id' | 'name' | 'occurs_at'>>
      >
      tasks: Table<
        TaskRow,
        Pick<TaskRow, 'name'> &
          Partial<
            Pick<
              TaskRow,
              | 'id'
              | 'owner_id'
              | 'description'
              | 'due_at'
              | 'subject_id'
              | 'event_id'
              | 'status'
              | 'completed_at'
              | 'created_at'
            >
          >,
        Partial<
          Pick<
            TaskRow,
            | 'name'
            | 'description'
            | 'due_at'
            | 'subject_id'
            | 'event_id'
            | 'status'
            | 'completed_at'
          >
        >
      >
      reminders: Table<
        ReminderRow,
        Pick<ReminderRow, 'remind_at'> &
          Partial<Pick<ReminderRow, 'id' | 'owner_id' | 'task_id' | 'milestone_id' | 'completed_at' | 'created_at'>>,
        Partial<Pick<ReminderRow, 'task_id' | 'milestone_id' | 'remind_at' | 'completed_at'>>
      >
      projects: Table<
        ProjectRow,
        Pick<ProjectRow, 'subject_id' | 'name'> &
          Partial<Pick<ProjectRow, 'id' | 'owner_id' | 'description' | 'due_at' | 'status' | 'created_at' | 'updated_at'>>,
        Partial<Pick<ProjectRow, 'name' | 'description' | 'due_at' | 'status' | 'updated_at'>>
      >
      project_phases: Table<
        ProjectPhaseRow,
        Pick<ProjectPhaseRow, 'project_id' | 'name'> &
          Partial<Pick<ProjectPhaseRow, 'id' | 'owner_id' | 'due_at' | 'status' | 'created_at' | 'updated_at'>>,
        Partial<Pick<ProjectPhaseRow, 'name' | 'due_at' | 'status' | 'updated_at'>>
      >
      goals: Table<
        GoalRow,
        Pick<GoalRow, 'name'> & Partial<Pick<GoalRow, 'id' | 'owner_id' | 'description' | 'due_on' | 'created_at' | 'updated_at'>>,
        Partial<Pick<GoalRow, 'name' | 'description' | 'due_on' | 'updated_at'>>
      >
      goal_steps: Table<
        GoalStepRow,
        Pick<GoalStepRow, 'goal_id' | 'name'> & Partial<Pick<GoalStepRow, 'id' | 'owner_id' | 'due_on' | 'completed' | 'created_at' | 'updated_at'>>,
        Partial<Pick<GoalStepRow, 'name' | 'due_on' | 'completed' | 'updated_at'>>
      >
      wishlist_items: Table<
        WishlistItemRow,
        Pick<WishlistItemRow, 'name'> & Partial<Pick<WishlistItemRow, 'id' | 'owner_id' | 'price' | 'url' | 'priority' | 'purchased' | 'created_at' | 'updated_at'>>,
        Partial<Pick<WishlistItemRow, 'name' | 'price' | 'url' | 'priority' | 'purchased' | 'updated_at'>>
      >
      task_time_sessions: Table<
        TaskTimeSessionRow,
        Pick<TaskTimeSessionRow, 'task_id'> & Partial<Pick<TaskTimeSessionRow, 'id' | 'owner_id' | 'started_at' | 'ended_at' | 'created_at'>>,
        Partial<Pick<TaskTimeSessionRow, 'task_id' | 'started_at' | 'ended_at'>>
      >
      study_files: Table<
        StudyFileRow,
        Pick<StudyFileRow, 'display_name' | 'object_path' | 'content_type' | 'size_bytes'> &
          Partial<Pick<StudyFileRow, 'id' | 'owner_id' | 'subject_id' | 'task_id' | 'created_at'>>,
        Partial<Pick<StudyFileRow, 'subject_id' | 'task_id' | 'display_name'>>
      >
      profiles: Table<
        ProfileRow,
        Pick<ProfileRow, 'id'> &
        Partial<Pick<ProfileRow, 'theme_id' | 'display_name' | 'avatar_path' | 'animations_enabled' | 'time_zone' | 'created_at' | 'updated_at'>>,
        Partial<Pick<ProfileRow, 'theme_id' | 'display_name' | 'avatar_path' | 'animations_enabled' | 'time_zone' | 'updated_at'>>
      >
      notes: Table<
        NoteRow,
        Pick<NoteRow, 'name' | 'description' | 'color' | 'background_opacity'> &
          Partial<Pick<NoteRow, 'id' | 'owner_id' | 'image_path' | 'created_at' | 'updated_at'>>,
        Partial<Pick<NoteRow, 'name' | 'description' | 'color' | 'background_opacity' | 'image_path' | 'updated_at'>>
      >
      money_categories: Table<
        MoneyCategoryRow,
        Pick<MoneyCategoryRow, 'name' | 'kind'> &
          Partial<Pick<MoneyCategoryRow, 'id' | 'owner_id' | 'created_at' | 'updated_at'>>,
        Partial<Pick<MoneyCategoryRow, 'name' | 'kind' | 'updated_at'>>
      >
      money_transactions: Table<
        MoneyTransactionRow,
        Pick<MoneyTransactionRow, 'category_id' | 'kind' | 'amount' | 'occurred_on'> &
          Partial<Pick<MoneyTransactionRow, 'id' | 'owner_id' | 'note' | 'created_at' | 'updated_at'>>,
        Partial<Pick<MoneyTransactionRow, 'category_id' | 'kind' | 'amount' | 'occurred_on' | 'note' | 'updated_at'>>
      >
      monthly_budgets: Table<
        MonthlyBudgetRow,
        Pick<MonthlyBudgetRow, 'category_id' | 'budget_month' | 'amount'> &
          Partial<Pick<MonthlyBudgetRow, 'id' | 'owner_id' | 'category_kind' | 'created_at' | 'updated_at'>>,
        Partial<Pick<MonthlyBudgetRow, 'category_id' | 'category_kind' | 'budget_month' | 'amount' | 'updated_at'>>
      >
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
