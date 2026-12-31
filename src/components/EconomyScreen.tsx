import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { currentDateKey, currentMonthKey } from '../lib/dates'
import { clearNetworkFailure, createSupabaseClient, takeNetworkFailure } from '../lib/supabase'
import type {
  MoneyCategoryRow,
  MoneyCategoryType,
  MoneyTransactionRow,
  MonthlyBudgetRow,
} from '../types/database'

type EconomyScreenProps = {
  supabase: ReturnType<typeof createSupabaseClient>
  userId: string
}

type MoneyCategoryForm = Pick<MoneyCategoryRow, 'name' | 'kind'>
type MoneyTransactionForm = Pick<
  MoneyTransactionRow,
  'category_id' | 'kind' | 'amount' | 'occurred_on' | 'note'
>

const currency = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
})

export default function EconomyScreen({ supabase, userId }: EconomyScreenProps) {
  const [month, setMonth] = useState(currentMonthKey)
  const [categories, setCategories] = useState<MoneyCategoryRow[]>([])
  const [transactions, setTransactions] = useState<MoneyTransactionRow[]>([])
  const [budgets, setBudgets] = useState<MonthlyBudgetRow[]>([])
  const [ready, setReady] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [retryAction, setRetryAction] = useState<(() => void) | null>(null)

  const monthStart = `${month}-01`
  const [year, monthNumber] = month.split('-').map(Number)
  const nextMonthStart = new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 10)

  const refreshData = useCallback(async () => {
    setLoading(true)
    setError('')
    setRetryAction(null)
    clearNetworkFailure()
    try {
      const [categoryResult, transactionResult, budgetResult] = await Promise.all([
        supabase.from('money_categories').select('*').order('kind').order('name'),
        supabase
          .from('money_transactions')
          .select('*')
          .gte('occurred_on', monthStart)
          .lt('occurred_on', nextMonthStart)
          .order('occurred_on', { ascending: false }),
        supabase.from('monthly_budgets').select('*').eq('budget_month', monthStart),
      ])
      const queryError =
        categoryResult.error ?? transactionResult.error ?? budgetResult.error
      if (queryError) throw new Error(queryError.message)
      setCategories(categoryResult.data ?? [])
      setTransactions(transactionResult.data ?? [])
      setBudgets(budgetResult.data ?? [])
      setReady(true)
      return true
    } catch (cause) {
      setReady(false)
      const failure = describeFailure(cause, 'No se pudieron cargar los datos de Economía.')
      setError(failure.message)
      if (failure.retryable) setRetryAction(() => () => void refreshData())
      return false
    } finally {
      setLoading(false)
    }
  }, [monthStart, nextMonthStart, supabase])

  useEffect(() => {
    void refreshData()
  }, [refreshData])

  async function mutate(
    operation: () => PromiseLike<{ error: { message: string } | null }>,
    fallback: string,
  ) {
    setBusy(true)
    setError('')
    setRetryAction(null)
    clearNetworkFailure()
    try {
      const { error: operationError } = await operation()
      if (operationError) throw new Error(operationError.message)
      await refreshData()
      return true
    } catch (cause) {
      const failure = describeFailure(cause, fallback)
      setError(failure.message)
      if (failure.retryable) {
        setRetryAction(() => () => {
          void mutate(operation, fallback)
        })
      }
      return false
    } finally {
      setBusy(false)
    }
  }

  const [categoryName, setCategoryName] = useState('')
  const [categoryKind, setCategoryKind] = useState<MoneyCategoryType>('expense')
  const [editingCategory, setEditingCategory] = useState<MoneyCategoryRow | null>(null)
  const [transactionKind, setTransactionKind] = useState<MoneyCategoryType>('expense')
  const [transactionCategoryId, setTransactionCategoryId] = useState('')
  const [transactionAmount, setTransactionAmount] = useState('')
  const [transactionDate, setTransactionDate] = useState(currentDateKey)
  const [transactionNote, setTransactionNote] = useState('')
  const [editingTransaction, setEditingTransaction] = useState<MoneyTransactionRow | null>(null)
  const [budgetCategoryId, setBudgetCategoryId] = useState('')
  const [budgetAmount, setBudgetAmount] = useState('')

  const incomeCategories = useMemo(
    () => categories.filter((category) => category.kind === 'income'),
    [categories],
  )
  const expenseCategories = useMemo(
    () => categories.filter((category) => category.kind === 'expense'),
    [categories],
  )
  const categoriesForTransaction = useMemo(
    () => transactionKind === 'income' ? incomeCategories : expenseCategories,
    [expenseCategories, incomeCategories, transactionKind],
  )

  useEffect(() => {
    if (transactionCategoryId && !categoriesForTransaction.some((item) => item.id === transactionCategoryId)) {
      setTransactionCategoryId('')
    }
  }, [categoriesForTransaction, transactionCategoryId])

  useEffect(() => {
    if (!expenseCategories.length) {
      setBudgetCategoryId('')
      setBudgetAmount('')
      return
    }
    if (!budgetCategoryId || !expenseCategories.some((item) => item.id === budgetCategoryId)) {
      const firstCategory = expenseCategories[0]
      setBudgetCategoryId(firstCategory.id)
    }
  }, [budgetCategoryId, expenseCategories])

  useEffect(() => {
    setBudgetAmount(
      budgets.find((budget) => budget.category_id === budgetCategoryId)?.amount.toFixed(2) ?? '',
    )
  }, [budgetCategoryId, budgets, month])

  const categoryById = useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories],
  )
  const incomeTotal = sumAmounts(transactions.filter((item) => item.kind === 'income'))
  const expenseTotal = sumAmounts(transactions.filter((item) => item.kind === 'expense'))
  const balance = incomeTotal - expenseTotal
  const expenseTotals = expenseCategories
    .map((category) => ({
      category,
      amount: sumAmounts(
        transactions.filter(
          (transaction) =>
            transaction.kind === 'expense' && transaction.category_id === category.id,
        ),
      ),
    }))
    .filter((item) => item.amount > 0)
    .sort((a, b) => b.amount - a.amount)
  const chartMaximum = Math.max(0, ...expenseTotals.map((item) => item.amount))
  const budgetCategory = budgets.find((item) => item.category_id === budgetCategoryId)

  async function submitCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form: MoneyCategoryForm = { name: categoryName.trim(), kind: categoryKind }
    const saved = await mutate(
      () =>
        editingCategory
          ? supabase
              .from('money_categories')
              .update({ name: form.name, updated_at: new Date().toISOString() })
              .eq('id', editingCategory.id)
          : supabase.from('money_categories').insert({ ...form, owner_id: userId }),
      'No se pudo guardar la categoría.',
    )
    if (saved) {
      setCategoryName('')
      setEditingCategory(null)
    }
  }

  function editCategory(category: MoneyCategoryRow) {
    setEditingCategory(category)
    setCategoryName(category.name)
    setCategoryKind(category.kind)
  }

  async function deleteCategory(category: MoneyCategoryRow) {
    if (!window.confirm(`¿Eliminar la categoría “${category.name}”? Si tiene movimientos o presupuestos, no se borrará.`)) {
      return
    }
    const deleted = await mutate(
      () => supabase.from('money_categories').delete().eq('id', category.id),
      'No se pudo eliminar la categoría.',
    )
    if (deleted && editingCategory?.id === category.id) {
      setEditingCategory(null)
      setCategoryName('')
    }
  }

  function resetTransactionForm() {
    setEditingTransaction(null)
    setTransactionKind('expense')
    setTransactionCategoryId('')
    setTransactionAmount('')
    setTransactionDate(currentDateKey())
    setTransactionNote('')
  }

  function editTransaction(transaction: MoneyTransactionRow) {
    setEditingTransaction(transaction)
    setTransactionKind(transaction.kind)
    setTransactionCategoryId(transaction.category_id)
    setTransactionAmount(transaction.amount.toFixed(2))
    setTransactionDate(transaction.occurred_on)
    setTransactionNote(transaction.note ?? '')
  }

  async function submitTransaction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const amount = Number(transactionAmount)
    if (!Number.isFinite(amount) || amount <= 0 || !transactionCategoryId) return
    const form: MoneyTransactionForm = {
      category_id: transactionCategoryId,
      kind: transactionKind,
      amount: Math.round(amount * 100) / 100,
      occurred_on: transactionDate,
      note: transactionNote.trim() || null,
    }
    const saved = await mutate(
      () =>
        editingTransaction
          ? supabase
              .from('money_transactions')
              .update({ ...form, updated_at: new Date().toISOString() })
              .eq('id', editingTransaction.id)
          : supabase
              .from('money_transactions')
              .insert({ ...form, owner_id: userId }),
      'No se pudo guardar el movimiento.',
    )
    if (saved) resetTransactionForm()
  }

  async function deleteTransaction(transaction: MoneyTransactionRow) {
    if (!window.confirm('¿Eliminar este movimiento?')) return
    await mutate(
      () => supabase.from('money_transactions').delete().eq('id', transaction.id),
      'No se pudo eliminar el movimiento.',
    )
  }

  function changeBudgetCategory(categoryId: string) {
    setBudgetCategoryId(categoryId)
    setBudgetAmount(
      budgets.find((budget) => budget.category_id === categoryId)?.amount.toFixed(2) ?? '',
    )
  }

  async function submitBudget(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const amount = Number(budgetAmount)
    if (!Number.isFinite(amount) || amount <= 0 || !budgetCategoryId) return
    await mutate(
      () =>
        supabase.from('monthly_budgets').upsert(
          {
            owner_id: userId,
            category_id: budgetCategoryId,
            category_kind: 'expense',
            budget_month: monthStart,
            amount: Math.round(amount * 100) / 100,
          },
          { onConflict: 'owner_id,category_id,budget_month' },
        ),
      'No se pudo guardar el presupuesto.',
    )
  }

  async function deleteBudget(budget: MonthlyBudgetRow) {
    const name = categoryById.get(budget.category_id)?.name ?? 'esta categoría'
    if (!window.confirm(`¿Quitar el presupuesto de ${name} para este mes?`)) return
    await mutate(
      () => supabase.from('monthly_budgets').delete().eq('id', budget.id),
      'No se pudo quitar el presupuesto.',
    )
  }

  return (
    <div className="page-content economy-screen">
      <header className="economy-header">
        <div>
          <span className="eyebrow">ECONOMÍA PERSONAL</span>
          <h2>Ingresos y gastos</h2>
          <p>{formatMonth(month)}</p>
        </div>
        <label className="economy-month">
          Mes
          <input
            aria-label="Mes del resumen"
            onChange={(event) => {
              const nextMonth = event.target.value
              if (!/^\d{4}-\d{2}$/.test(nextMonth)) return
              setMonth(nextMonth)
              if (!editingTransaction) setTransactionDate(`${nextMonth}-01`)
            }}
            type="month"
            value={month}
          />
        </label>
      </header>

      {error && (
        <div className="alert" role="alert">
          <span>{error}</span>
          {retryAction && (
            <button className="retry-button" onClick={retryAction} type="button">
              Reintentar
            </button>
          )}
        </div>
      )}
      {loading && <div className="loading-line">Sincronizando Economía…</div>}
      {!ready && !loading && (
        <section className="panel">
          <h3 className="economy-section-title">Configurar Economía</h3>
          <p className="study-setup-notice">
            Aplica la migración <code>20261231000025_personal_finance.sql</code> para habilitar
            las categorías, movimientos y presupuestos. No modifica ni borra datos anteriores.
          </p>
        </section>
      )}

      {ready && (
        <>
          <section className="money-summary-grid" aria-label="Resumen mensual">
            <SummaryCard label="Ingresos" amount={incomeTotal} kind="income" />
            <SummaryCard label="Gastos" amount={expenseTotal} kind="expense" />
            <SummaryCard label="Balance" amount={balance} kind={balance < 0 ? 'expense' : 'income'} />
          </section>

          <div className="economy-grid">
            <section className="panel">
              <div className="economy-panel-heading">
                <div>
                  <span className="eyebrow">CATÁLOGO</span>
                  <h3 className="economy-section-title">Categorías</h3>
                </div>
                <span className="panel-count">{categories.length}</span>
              </div>
              <form className="category-form" onSubmit={(event) => void submitCategory(event)}>
                <label>
                  Nombre
                  <input
                    maxLength={80}
                    onChange={(event) => setCategoryName(event.target.value)}
                    placeholder="Ej. Transporte"
                    required
                    value={categoryName}
                  />
                </label>
                <label>
                  Tipo
                  <select
                    disabled={Boolean(editingCategory)}
                    onChange={(event) => setCategoryKind(event.target.value as MoneyCategoryType)}
                    value={categoryKind}
                  >
                    <option value="expense">Gasto</option>
                    <option value="income">Ingreso</option>
                  </select>
                </label>
                <div className="category-form-actions">
                  <button className="secondary-button" disabled={busy || !categoryName.trim()} type="submit">
                    {editingCategory ? 'Guardar' : 'Agregar'}
                  </button>
                  {editingCategory && (
                    <button
                      className="text-button"
                      onClick={() => {
                        setEditingCategory(null)
                        setCategoryName('')
                      }}
                      type="button"
                    >
                      Cancelar
                    </button>
                  )}
                </div>
              </form>
              <div className="category-list">
                {categories.map((category, index) => (
                  <div className="category-row" key={category.id}>
                    <span className={`category-dot chart-palette-${index % 4}`} />
                    <span className="category-name">{category.name}</span>
                    <span className={`category-kind kind-${category.kind}`}>
                      {category.kind === 'income' ? 'Ingreso' : 'Gasto'}
                    </span>
                    <button
                      aria-label={`Editar categoría ${category.name}`}
                      className="text-button"
                      disabled={busy}
                      onClick={() => editCategory(category)}
                      type="button"
                    >
                      Editar
                    </button>
                    <button
                      aria-label={`Eliminar categoría ${category.name}`}
                      className="text-button danger-text"
                      disabled={busy}
                      onClick={() => void deleteCategory(category)}
                      type="button"
                    >
                      Borrar
                    </button>
                  </div>
                ))}
                {!categories.length && (
                  <p className="economy-empty">Agrega categorías para organizar tus movimientos.</p>
                )}
              </div>
            </section>

            <section className="panel">
              <div className="economy-panel-heading">
                <div>
                  <span className="eyebrow">LÍMITE MENSUAL</span>
                  <h3 className="economy-section-title">Presupuestos</h3>
                </div>
                <span className="economy-month-label">{formatMonth(month)}</span>
              </div>
              {expenseCategories.length ? (
                <>
                  <form className="budget-form" onSubmit={(event) => void submitBudget(event)}>
                    <label>
                      Categoría de gasto
                      <select
                        onChange={(event) => changeBudgetCategory(event.target.value)}
                        value={budgetCategoryId}
                      >
                        {expenseCategories.map((category) => (
                          <option key={category.id} value={category.id}>{category.name}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Presupuesto en MXN
                      <input
                        inputMode="decimal"
                        min="0.01"
                        onChange={(event) => setBudgetAmount(event.target.value)}
                        required
                        step="0.01"
                        type="number"
                        value={budgetAmount}
                      />
                    </label>
                    <button className="secondary-button" disabled={busy || !budgetAmount} type="submit">
                      {budgetCategory ? 'Actualizar límite' : 'Guardar límite'}
                    </button>
                  </form>
                  <div className="budget-list">
                    {budgets.map((budget) => {
                      const category = categoryById.get(budget.category_id)
                      const spent = sumAmounts(
                        transactions.filter(
                          (item) =>
                            item.kind === 'expense' && item.category_id === budget.category_id,
                        ),
                      )
                      const percent = (spent / budget.amount) * 100
                      const meterType = percent >= 100 ? 'over' : percent >= 80 ? 'warning' : 'safe'
                      return (
                        <article className="budget-card" key={budget.id}>
                          <div className="budget-card-heading">
                            <strong>{category?.name ?? 'Categoría'}</strong>
                            <span>{currency.format(spent)} / {currency.format(budget.amount)}</span>
                          </div>
                          <div
                            aria-label={`${category?.name ?? 'Categoría'}: ${Math.round(percent)}% del presupuesto utilizado`}
                            aria-valuemax={100}
                            aria-valuemin={0}
                            aria-valuenow={Math.min(100, Math.round(percent))}
                            className={`life-meter life-meter-${meterType}`}
                            role="progressbar"
                          >
                            <span style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
                          </div>
                          <div className="budget-card-footer">
                            <small>
                              {spent > budget.amount
                                ? `Excedido por ${currency.format(spent - budget.amount)}`
                                : `Disponible ${currency.format(budget.amount - spent)}`}
                            </small>
                            <button
                              className="text-button danger-text"
                              disabled={busy}
                              onClick={() => void deleteBudget(budget)}
                              type="button"
                            >
                              Quitar
                            </button>
                          </div>
                        </article>
                      )
                    })}
                    {!budgets.length && (
                      <p className="economy-empty">Aún no hay presupuestos para este mes.</p>
                    )}
                  </div>
                </>
              ) : (
                <p className="economy-empty">Agrega una categoría de gasto para definir presupuestos.</p>
              )}
            </section>
          </div>

          <section className="panel">
            <div className="economy-panel-heading">
              <div>
                <span className="eyebrow">REGISTRO</span>
                <h3 className="economy-section-title">
                  {editingTransaction ? 'Editar movimiento' : 'Nuevo movimiento'}
                </h3>
              </div>
            </div>
            <form className="transaction-form" onSubmit={(event) => void submitTransaction(event)}>
                <label>
                  Tipo
                  <select
                    onChange={(event) => setTransactionKind(event.target.value as MoneyCategoryType)}
                    value={transactionKind}
                  >
                    <option value="expense">Gasto</option>
                    <option value="income">Ingreso</option>
                  </select>
                </label>
                <label>
                  Monto (MXN)
                  <input
                    inputMode="decimal"
                    min="0.01"
                    onChange={(event) => setTransactionAmount(event.target.value)}
                    required
                    step="0.01"
                    type="number"
                    value={transactionAmount}
                  />
                </label>
                <label>
                  Categoría
                  <select
                    disabled={!categoriesForTransaction.length}
                    onChange={(event) => setTransactionCategoryId(event.target.value)}
                    value={transactionCategoryId}
                  >
                    <option value="">Selecciona una categoría</option>
                    {categoriesForTransaction.map((category) => (
                      <option key={category.id} value={category.id}>{category.name}</option>
                    ))}
                  </select>
                </label>
                {!categoriesForTransaction.length && (
                  <p className="economy-empty">
                    Agrega primero una categoría de {transactionKind === 'income' ? 'ingreso' : 'gasto'}.
                  </p>
                )}
                <label>
                  Fecha
                  <input
                    onChange={(event) => setTransactionDate(event.target.value)}
                    required
                    type="date"
                    value={transactionDate}
                  />
                </label>
                <label className="transaction-note-field">
                  Nota <span className="optional">opcional</span>
                  <input
                    maxLength={500}
                    onChange={(event) => setTransactionNote(event.target.value)}
                    value={transactionNote}
                  />
                </label>
                <div className="transaction-form-actions">
                  <button className="primary-button" disabled={busy || !transactionCategoryId || !transactionAmount} type="submit">
                    {busy ? 'Guardando…' : editingTransaction ? 'Guardar cambios' : 'Agregar movimiento'}
                  </button>
                  {editingTransaction && (
                    <button className="text-button" onClick={resetTransactionForm} type="button">Cancelar</button>
                  )}
                </div>
            </form>
          </section>

          <div className="economy-grid economy-bottom-grid">
            <section className="panel">
              <div className="economy-panel-heading">
                <div>
                  <span className="eyebrow">DEL MES</span>
                  <h3 className="economy-section-title">Gastos por categoría</h3>
                </div>
              </div>
              {expenseTotals.length ? (
                <div className="expense-chart">
                  {expenseTotals.map(({ category, amount }, index) => (
                    <div className="expense-chart-row" key={category.id}>
                      <div className="expense-chart-label">
                        <span className={`category-dot chart-palette-${index % 4}`} />
                        <strong>{category.name}</strong>
                        <span>{currency.format(amount)}</span>
                      </div>
                      <div className="expense-chart-track">
                        <span
                          className={`chart-bar chart-palette-${index % 4}`}
                          style={{ width: `${(amount / chartMaximum) * 100}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="economy-empty">Registra gastos para ver la gráfica del mes.</p>
              )}
            </section>

            <section className="panel">
              <div className="economy-panel-heading">
                <div>
                  <span className="eyebrow">MOVIMIENTOS DEL MES</span>
                  <h3 className="economy-section-title">Registro reciente</h3>
                </div>
                <span className="panel-count">{transactions.length}</span>
              </div>
              {transactions.length ? (
                <div className="transaction-list">
                  {transactions.map((transaction) => (
                    <article className="transaction-row" key={transaction.id}>
                      <div className="transaction-main">
                        <span className={`transaction-kind-mark kind-${transaction.kind}`}>
                          {transaction.kind === 'income' ? '+' : '−'}
                        </span>
                        <div>
                          <strong>{categoryById.get(transaction.category_id)?.name ?? 'Categoría'}</strong>
                          <small>
                            {formatShortDate(transaction.occurred_on)}
                            {transaction.note ? ` · ${transaction.note}` : ''}
                          </small>
                        </div>
                      </div>
                      <div className="transaction-end">
                        <strong className={`money-amount money-amount-${transaction.kind}`}>
                          {transaction.kind === 'income' ? '+' : '−'}{currency.format(transaction.amount)}
                        </strong>
                        <div className="transaction-actions">
                          <button
                            aria-label="Editar movimiento"
                            className="text-button"
                            disabled={busy}
                            onClick={() => editTransaction(transaction)}
                            type="button"
                          >
                            Editar
                          </button>
                          <button
                            aria-label="Eliminar movimiento"
                            className="text-button danger-text"
                            disabled={busy}
                            onClick={() => void deleteTransaction(transaction)}
                            type="button"
                          >
                            Borrar
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="economy-empty">Todavía no hay movimientos en este mes.</p>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  )
}

function SummaryCard({
  label,
  amount,
  kind,
}: {
  label: string
  amount: number
  kind: 'income' | 'expense'
}) {
  return (
    <article className={`money-summary-card summary-${kind}`}>
      <span>{label}</span>
      <strong>{currency.format(amount)}</strong>
      <small>MXN · mes seleccionado</small>
    </article>
  )
}

function sumAmounts(items: MoneyTransactionRow[]) {
  return Math.round(items.reduce((sum, item) => sum + item.amount, 0) * 100) / 100
}

function formatMonth(month: string) {
  const [year, monthNumber] = month.split('-').map(Number)
  return new Intl.DateTimeFormat('es-MX', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, monthNumber - 1, 1)))
}

function formatShortDate(date: string) {
  const [year, month, day] = date.split('-').map(Number)
  return new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)))
}

function describeFailure(cause: unknown, fallback: string) {
  const request = takeNetworkFailure()
  if (request) {
    return {
      message: `Error de red con Supabase: ${request.method} ${request.url} — ${request.error}.`,
      retryable: true,
    }
  }
  return {
    message: cause instanceof Error ? `${fallback} ${cause.message}` : fallback,
    retryable: false,
  }
}
