import { Calendar, CircleAlert, CircleCheck, Clock, LoaderCircle, Pencil, Play, Plus, Search, Trash2, Upload, Users, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Field } from '../components/field';
import { PageHeader } from '../components/page-header';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { ServerPathPicker } from '../components/server-path-picker';
import { Input } from '../components/ui/input';
import { Separator } from '../components/ui/separator';
import { Textarea } from '../components/ui/textarea';
import { useAuth } from '../contexts/auth-context';
import { useHub } from '../contexts/hub-context';
import { WEEKDAY_OPTIONS } from '../lib/constants';

import { api } from '../lib/api';
import type { Department, ManagedUser, RobotSchemaField, ScheduledTask } from '../lib/types';
import { cn, departmentLabel, formatDate } from '../lib/utils';

type Draft = {
  id?: string;
  name: string;
  robotId: string;
  frequency: 'once' | 'daily' | 'weekly' | 'monthly';
  timesOfDay: string[];
  startDate: string;
  dayOfWeek: string;
  dayOfMonth: string;
  notes: string;
  isActive: boolean;
  parameters: Record<string, string | boolean>;
  recipientScope: 'none' | 'all' | 'departments' | 'specific';
  recipientDepartments: Department[];
  recipientUserIds: string[];
  creditMode: 'creator' | 'users' | 'department';
  creditUserIds: string[];
  creditDepartment: string;
  // Verificação por tempo (minutos, como texto do campo). Os três em branco = "sem verificação".
  verifyT0: string;
  verifyT1: string;
  verifyT2: string;
  // Teto de tempo (só vale sem T0/T1/T2) e dependência de outro agendamento.
  limitEnabled: boolean;
  limitMinutes: string;
  dependsOn: string;
};

export function SchedulesPage() {
  const { user } = useAuth();
  const { hub, hubError, notify, refreshHub, departments } = useHub();
  const [tasks, setTasks] = useState<ScheduledTask[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [templateFiles, setTemplateFiles] = useState<Record<string, File[]>>({});
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [confirmDeleteTaskId, setConfirmDeleteTaskId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [allUsers, setAllUsers] = useState<ManagedUser[]>([]);
  const [query, setQuery] = useState('');
  const [confirmRunTaskId, setConfirmRunTaskId] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const navigate = useNavigate();

  const robots = useMemo(() => hub?.robots ?? [], [hub?.robots]);
  const selectedRobot = robots.find((robot) => robot.id === draft.robotId) ?? null;
  const selectedTask = tasks.find((task) => task.id === selectedTaskId) ?? null;

  const filteredTasks = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return tasks;
    return tasks.filter(
      (t) =>
        t.name.toLowerCase().includes(term) ||
        t.robot.name.toLowerCase().includes(term),
    );
  }, [tasks, query]);

  useEffect(() => {
    void loadTasks();
    if (user?.role === 'admin') {
      void api<ManagedUser[]>('/users').then(setAllUsers).catch(() => {});
    }
  }, [user?.role]);

  useEffect(() => {
    if (!selectedTask) {
      setDraft({
        ...emptyDraft(),
        robotId: robots[0]?.id ?? '',
      });
      setTemplateFiles({});
      return;
    }

    const scope = selectedTask.recipientScope ?? 'specific';
    setDraft({
      id: selectedTask.id,
      name: selectedTask.name,
      robotId: selectedTask.robotId,
      frequency: selectedTask.frequency,
      timesOfDay: selectedTask.timesOfDay?.length > 0 ? selectedTask.timesOfDay : [selectedTask.timeOfDay],
      startDate: toDateInputValue(selectedTask.startDate || selectedTask.nextRunAt),
      dayOfWeek:
        selectedTask.dayOfWeek === null || selectedTask.dayOfWeek === undefined
          ? ''
          : String(selectedTask.dayOfWeek),
      dayOfMonth:
        selectedTask.dayOfMonth === null || selectedTask.dayOfMonth === undefined
          ? ''
          : String(selectedTask.dayOfMonth),
      notes: selectedTask.notes ?? '',
      isActive: selectedTask.isActive,
      parameters: normalizeParameters(selectedTask.parameters ?? {}),
      recipientScope: scope === 'specific' && (selectedTask.recipientUserIds ?? []).length === 0 ? 'none' : scope as Draft['recipientScope'],
      recipientDepartments: (selectedTask.recipientDepartments ?? []) as Department[],
      recipientUserIds: selectedTask.recipientUserIds ?? [],
      creditMode: (selectedTask.creditMode as Draft['creditMode']) ?? 'creator',
      creditUserIds: selectedTask.creditUserIds ?? [],
      creditDepartment: selectedTask.creditDepartment ?? '',
      verifyT0: selectedTask.verifyT0Minutes != null ? String(selectedTask.verifyT0Minutes) : '',
      verifyT1: selectedTask.verifyT1Minutes != null ? String(selectedTask.verifyT1Minutes) : '',
      verifyT2: selectedTask.verifyT2Minutes != null ? String(selectedTask.verifyT2Minutes) : '',
      limitEnabled: selectedTask.maxRuntimeMinutes != null,
      limitMinutes: selectedTask.maxRuntimeMinutes != null ? String(selectedTask.maxRuntimeMinutes) : '',
      dependsOn: selectedTask.dependsOnTaskId ?? '',
    });
    setTemplateFiles({});
  }, [selectedTask, robots]);

  async function loadTasks() {
    try {
      const data = await api<ScheduledTask[]>('/scheduled-tasks');
      setTasks(data);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Não foi possível carregar os agendamentos.');
    }
  }

  function startCreating() {
    setSelectedTaskId(null);
    setIsCreatingNew(true);
    setConfirmDeleteTaskId(null);
    setDraft((current) => ({
      ...emptyDraft(),
      robotId:
        current.robotId && robots.some((robot) => robot.id === current.robotId)
          ? current.robotId
          : robots[0]?.id || '',
    }));
    setTemplateFiles({});
  }

  // "Rodar agora": cria uma execução manual com os dados salvos do agendamento e abre o acompanhamento dela.
  async function handleRunNow(task: ScheduledTask) {
    setIsRunning(true);
    try {
      const { executionId } = await api<{ executionId: string }>(`/scheduled-tasks/${task.id}/run-now`, { method: 'POST' });
      setConfirmRunTaskId(null);
      notify(`"${task.name}" foi para a fila.`);
      void navigate(`/executions/${executionId}`);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Não foi possível rodar o agendamento agora.');
    } finally {
      setIsRunning(false);
    }
  }

  async function handleDeleteTask(taskId: string, taskName: string) {
    try {
      await api(`/scheduled-tasks/${taskId}`, { method: 'DELETE' });
      notify(`Agendamento "${taskName}" excluído.`);
      setConfirmDeleteTaskId(null);
      if (selectedTaskId === taskId) {
        setSelectedTaskId(null);
      }
      await loadTasks();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Não foi possível excluir o agendamento.');
      setConfirmDeleteTaskId(null);
    }
  }

  async function handleSave() {
    if (isSaving) return;
    setIsSaving(true);
    try {
      if (!draft.name.trim()) { notify('Informe um nome para o agendamento.'); return; }
      if (!draft.robotId) { notify('Selecione uma automação.'); return; }
      if (!draft.startDate) { notify('Selecione um dia para iniciar o agendamento.'); return; }
      const validTimes = draft.timesOfDay.filter((t) => /^\d{2}:\d{2}$/.test(t));
      if (validTimes.length === 0) { notify('Informe pelo menos um horário válido.'); return; }
      if (draft.frequency === 'weekly' && draft.dayOfWeek === '') { notify('Selecione o dia da semana.'); return; }
      if (draft.frequency === 'monthly') {
        const day = Number(draft.dayOfMonth);
        if (!Number.isInteger(day) || day < 0 || day > 31) { notify('Informe um dia do mês entre 1 e 31 ou marque o último dia útil.'); return; }
      }
      if (user?.role === 'admin') {
        const t = [draft.verifyT0, draft.verifyT1, draft.verifyT2].map((v) => v.trim());
        const filled = t.filter(Boolean).length;
        if (filled > 0 && filled < 3) { notify('Verificação por tempo: preencha T0, T1 e T2, ou deixe os três em branco.'); return; }
        if (filled === 3 && !t.every((v) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 1440)) {
          notify('Verificação por tempo: use minutos inteiros de 1 a 1440.');
          return;
        }
        const semT = filled === 0;
        if (semT && draft.limitEnabled && !(/^\d+$/.test(draft.limitMinutes.trim()) && Number(draft.limitMinutes) >= 1 && Number(draft.limitMinutes) <= 1440)) {
          notify('Teto de tempo: informe minutos inteiros de 1 a 1440.');
          return;
        }
        if (draft.dependsOn) {
          const target = tasks.find((t) => t.id === draft.dependsOn);
          if (!target) { notify('O agendamento indicado em "Depende de" não existe mais.'); return; }
          if (!hasTimeLimit(target)) {
            notify(`O agendamento "${target.name}" precisa ter verificação por tempo ou teto de tempo para que outro dependa dele.`);
            return;
          }
        }
      }
      const now = new Date();
      const testDate = new Date(`${draft.startDate}T${validTimes[0]}:00`);
      if (Number.isNaN(testDate.getTime())) { notify('Data ou horário inválido.'); return; }
      const originalStartDate = selectedTask ? toDateInputValue(selectedTask.startDate || selectedTask.nextRunAt) : null;
      const originalTimes = selectedTask
        ? (selectedTask.timesOfDay?.length > 0 ? selectedTask.timesOfDay : [selectedTask.timeOfDay])
        : [];
      const dateChanged =
        !draft.id ||
        draft.startDate !== originalStartDate ||
        JSON.stringify([...validTimes].sort()) !== JSON.stringify([...originalTimes].sort());
      if (dateChanged) {
        const today = todayDateInputValue();
        if (draft.startDate < today) { notify('Escolha uma data futura ou de hoje para o agendamento.'); return; }
        if (draft.startDate === today) {
          const anyFuture = validTimes.some((t) => new Date(`${draft.startDate}T${t}:00`) > now);
          if (!anyFuture) { notify('Para hoje, pelo menos um horário de disparo deve ser futuro.'); return; }
        }
      }
      const formData = new FormData();
      if (draft.id) formData.append('id', draft.id);
      formData.append('name', draft.name);
      formData.append('robotId', draft.robotId);
      formData.append('frequency', draft.frequency);
      formData.append('timesOfDay', JSON.stringify(validTimes));
      formData.append('startDate', draft.startDate);
      formData.append('dayOfWeek', draft.frequency === 'weekly' ? String(Number(draft.dayOfWeek)) : '');
      formData.append('dayOfMonth', draft.frequency === 'monthly' ? String(Number(draft.dayOfMonth)) : '');
      formData.append('notes', draft.notes);
      formData.append('isActive', String(draft.isActive));
      formData.append('parameters', JSON.stringify(draft.parameters));
      if (user?.role === 'admin') {
        // Sempre enviados (em branco = "sem verificação"); quem não é admin não os envia e o servidor preserva o que existe.
        formData.append('verifyT0Minutes', draft.verifyT0.trim());
        formData.append('verifyT1Minutes', draft.verifyT1.trim());
        formData.append('verifyT2Minutes', draft.verifyT2.trim());
        const semT = [draft.verifyT0, draft.verifyT1, draft.verifyT2].every((v) => v.trim() === '');
        formData.append('maxRuntimeMinutes', semT && draft.limitEnabled ? draft.limitMinutes.trim() : '');
        formData.append('dependsOnTaskId', draft.dependsOn);
        const apiScope = draft.recipientScope === 'none' ? 'specific' : draft.recipientScope;
        formData.append('recipientScope', apiScope);
        formData.append('recipientDepartments', JSON.stringify(draft.recipientScope === 'departments' ? draft.recipientDepartments : []));
        formData.append('recipientUserIds', JSON.stringify(draft.recipientScope === 'specific' ? draft.recipientUserIds : []));
        formData.append('creditMode', draft.creditMode);
        formData.append('creditUserIds', JSON.stringify(draft.creditMode === 'users' ? draft.creditUserIds : []));
        if (draft.creditMode === 'department') {
          formData.append('creditDepartment', draft.creditDepartment);
        }
      }
      Object.values(templateFiles).forEach((files) => {
        files.forEach((file) => formData.append('templateFiles', file));
      });
      await api('/scheduled-tasks', { method: 'POST', body: formData });
      notify('Agendamento salvo com sucesso.');
      setTemplateFiles({});
      setIsCreatingNew(false);
      await loadTasks();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Não foi possível salvar o agendamento.');
    } finally {
      setIsSaving(false);
    }
  }

  const isEditorOpen = Boolean(selectedTaskId) || isCreatingNew;

  return (
    <div className="grid grid-cols-1 gap-5">
      <PageHeader
        title={<>Agendamentos <span className="text-sky-600 dark:text-sky-400">automáticos</span></>}
        description="Programe robôs para rodar em horários fixos. O hub cria execuções reais usando a mesma fila e auditoria."
        actions={
          <Button onClick={startCreating}>
            <Plus className="mr-2 h-4 w-4" />
            Novo agendamento
          </Button>
        }
      />

      {hubError ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-600 dark:border-rose-500/30 dark:bg-rose-950/20 dark:text-rose-400">
          <span>Não foi possível carregar as automações do hub — o formulário pode estar incompleto.</span>
          <Button variant="outline" onClick={() => void refreshHub()}>
            Tentar novamente
          </Button>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[360px_1fr] xl:items-start">
        <Card className="h-fit rounded-3xl">
          <CardHeader>
            <CardTitle>Agendamentos criados</CardTitle>
            <CardDescription>
              {user?.role === 'admin'
                ? 'Visão completa do ambiente.'
                : user?.role === 'manager'
                  ? 'Você vê os seus agendamentos e os do seu departamento.'
                  : 'Você vê apenas os seus agendamentos.'}
            </CardDescription>
            <div className="relative pt-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input className="h-9 pl-9 text-sm" placeholder="Buscar agendamento..." value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
          </CardHeader>
          <CardContent className="max-h-[62vh] overflow-y-auto px-2 pb-2">
            {filteredTasks.length === 0 ? (
              <p className="px-2 py-1 text-sm text-slate-500 dark:text-zinc-400">
                {query ? `Nenhum agendamento encontrado para "${query}".` : 'Nenhum agendamento criado ainda.'}
              </p>
            ) : null}
            {filteredTasks.map((task) => {
              const isSelected = task.id === selectedTaskId;
              const isConfirmingDelete = confirmDeleteTaskId === task.id;

              return (
                <div
                  key={task.id}
                  className={[
                    'group flex items-start gap-2 rounded-xl px-2 py-2 transition',
                    isSelected
                      ? 'bg-slate-100 dark:bg-[#1b1b20]'
                      : 'hover:bg-slate-50 dark:hover:bg-white/[0.03]',
                  ].join(' ')}
                >
                  {/* status dot */}
                  <div className="mt-[5px] flex-shrink-0">
                    <span
                      role="img"
                      aria-label={taskDot(task).label}
                      title={taskDot(task).label}
                      className={`block h-2 w-2 rounded-full ${taskDot(task).color}`}
                    />
                  </div>

                  {/* name + robot + countdown */}
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left"
                    onClick={() => {
                      setSelectedTaskId(task.id);
                      setIsCreatingNew(false);
                      setConfirmDeleteTaskId(null);
                    }}
                  >
                    <span className={`block text-sm font-medium leading-snug ${task.isActive ? 'text-slate-900 dark:text-zinc-100' : 'text-slate-400 dark:text-zinc-500'}`}>
                      {task.name}
                    </span>
                    <span className="block text-xs text-slate-400 dark:text-zinc-500">
                      {task.robot.name}{!task.isActive ? ' · Pausado' : ''}
                      {taskHasFailed(task) ? <span className="font-medium text-rose-500 dark:text-rose-400"> · Erro na última execução</span> : null}
                    </span>
                    <CountdownLabel task={task} />
                  </button>

                  {/* actions */}
                  <div className="flex flex-shrink-0 items-center gap-0.5">
                    {isConfirmingDelete ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteTaskId(null)}
                          className="text-xs font-medium text-slate-500 hover:text-slate-700 dark:text-zinc-500 dark:hover:text-zinc-300"
                        >
                          Não
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteTask(task.id, task.name)}
                          className="text-xs font-medium text-rose-500 hover:text-rose-600 dark:text-rose-400 dark:hover:text-rose-300"
                        >
                          Excluir
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          aria-label={`Editar "${task.name}"`}
                          onClick={() => {
                            setSelectedTaskId(task.id);
                            setIsCreatingNew(false);
                            setConfirmDeleteTaskId(null);
                          }}
                          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:text-zinc-600 dark:hover:bg-white/5 dark:hover:text-zinc-300"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Excluir "${task.name}"`}
                          onClick={() => setConfirmDeleteTaskId(task.id)}
                          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-500 dark:text-zinc-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 gap-6">
          {isEditorOpen ? (
          <>
          {selectedTask && !isCreatingNew ? (
            <TaskSummary
              task={selectedTask}
              allTasks={tasks}
              departmentsLabel={selectedTask.user.departments.map((d) => departmentLabel(d, departments)).join(', ')}
              canRun={user?.role === 'admin' || user?.departments.includes('inovacao') === true || selectedTask.userId === user?.id}
              confirming={confirmRunTaskId === selectedTask.id}
              running={isRunning}
              onAskRun={() => setConfirmRunTaskId(selectedTask.id)}
              onCancelRun={() => setConfirmRunTaskId(null)}
              onRun={() => void handleRunNow(selectedTask)}
            />
          ) : null}

          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500 dark:text-zinc-400">
            <Badge className="border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-500/35 dark:bg-slate-800 dark:text-zinc-200">
              Robô: {selectedRobot?.name ?? 'Selecione'}
            </Badge>
            <Badge className="border-indigo-200 bg-indigo-100 text-indigo-700 dark:border-indigo-500/40 dark:bg-indigo-950 dark:text-indigo-200">
              Frequência: {frequencyLabel(draft.frequency)}
            </Badge>
            <Badge className="border-sky-200 bg-sky-100 text-sky-700 dark:border-sky-500/40 dark:bg-sky-950 dark:text-sky-200">
              {draft.timesOfDay.length === 1
                ? `Horário ${draft.timesOfDay[0] || '--:--'}`
                : `${draft.timesOfDay.length} horários`}
            </Badge>
            <Badge variant={draft.isActive ? 'success' : 'muted'}>
              {draft.isActive ? 'Ativo' : 'Pausado'}
            </Badge>
          </div>

          <Card className="rounded-3xl">
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
              <div>
                <CardTitle>
                  {draft.id ? `Editar "${draft.name || 'agendamento'}"` : 'Novo agendamento'}
                </CardTitle>
                <CardDescription>
                  Defina quando o robô roda e com quais parâmetros e destinatários.
                </CardDescription>
              </div>
              <Button size="sm" variant="outline" disabled={isSaving} onClick={handleSave}>
                {isSaving ? 'Salvando...' : 'Salvar'}
              </Button>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-8">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <Field label="Nome do agendamento">
                  <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                </Field>
                <Field label="Automação">
                  <select
                    className="flex h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-400 focus:ring-4 focus:ring-sky-100 dark:border-[#2b2b31] dark:bg-[#0f0f10] dark:text-zinc-100 dark:focus:ring-sky-900/35"
                    value={draft.robotId}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        robotId: e.target.value,
                        parameters: {},
                      })
                    }
                  >
                    {robots.map((robot) => (
                      <option key={robot.id} value={robot.id}>
                        {robot.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Frequência">
                  <select
                    className="flex h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-400 focus:ring-4 focus:ring-sky-100 dark:border-[#2b2b31] dark:bg-[#0f0f10] dark:text-zinc-100 dark:focus:ring-sky-900/35"
                    value={draft.frequency}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        frequency: e.target.value as Draft['frequency'],
                      })
                    }
                  >
                    <option value="once">Uma vez</option>
                    <option value="daily">Diário</option>
                    <option value="weekly">Semanal</option>
                    <option value="monthly">Mensal</option>
                  </select>
                </Field>
                <Field label="Horários de disparo" hint="O robô dispara em cada horário listado, todos os dias válidos da frequência escolhida." className="md:col-span-2">
                  <div className="grid grid-cols-1 gap-2">
                    {draft.timesOfDay.map((t, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <Input
                          type="time"
                          value={t}
                          onChange={(e) => {
                            const next = [...draft.timesOfDay];
                            next[idx] = e.target.value;
                            setDraft({ ...draft, timesOfDay: next });
                          }}
                        />
                        {draft.timesOfDay.length > 1 && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`Remover horário ${t || idx + 1}`}
                            onClick={() =>
                              setDraft({
                                ...draft,
                                timesOfDay: draft.timesOfDay.filter((_, i) => i !== idx),
                              })
                            }
                            className="h-10 w-10 shrink-0 p-0 text-slate-400 hover:border-rose-300 hover:text-rose-500 dark:text-zinc-500 dark:hover:border-rose-700 dark:hover:text-rose-400"
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    ))}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="justify-self-start"
                      onClick={() =>
                        setDraft({ ...draft, timesOfDay: [...draft.timesOfDay, '09:00'] })
                      }
                    >
                      <Plus className="mr-2 h-4 w-4" />
                      Adicionar horário
                    </Button>
                  </div>
                </Field>
                <Field label="Dia da primeira execução">
                  <Input
                    type="date"
                    min={todayDateInputValue()}
                    value={draft.startDate}
                    onChange={(e) => setDraft({ ...draft, startDate: e.target.value })}
                  />
                </Field>
                {draft.frequency === 'weekly' ? (
                  <Field label="Dia da semana">
                    <select
                      className="flex h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-400 focus:ring-4 focus:ring-sky-100 dark:border-[#2b2b31] dark:bg-[#0f0f10] dark:text-zinc-100 dark:focus:ring-sky-900/35"
                      value={draft.dayOfWeek}
                      onChange={(e) => setDraft({ ...draft, dayOfWeek: e.target.value })}
                    >
                      <option value="">Selecione</option>
                      {WEEKDAY_OPTIONS.map((option) => (
                        <option key={option.value} value={String(option.value)}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                ) : null}
                {draft.frequency === 'monthly' ? (
                  // dayOfMonth "0" = último dia útil (segunda a sexta) do mês; ver LAST_BUSINESS_DAY na API.
                  // O checkbox fica FORA do <Field> (que é um <label>: o clique iria para o outro controle).
                  <div className="grid gap-2">
                    {draft.dayOfMonth !== '0' ? (
                      <Field label="Dia do mês">
                        <Input
                          type="number"
                          min="1"
                          max="31"
                          value={draft.dayOfMonth}
                          onChange={(e) => setDraft({ ...draft, dayOfMonth: e.target.value })}
                        />
                      </Field>
                    ) : (
                      <span className="text-sm font-medium">Dia do mês</span>
                    )}
                    <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-zinc-300">
                      <input
                        type="checkbox"
                        checked={draft.dayOfMonth === '0'}
                        onChange={(e) => setDraft({ ...draft, dayOfMonth: e.target.checked ? '0' : '1' })}
                      />
                      Último dia útil do mês (seg. a sex.; feriados não contam)
                    </label>
                  </div>
                ) : null}
                <Field className="md:col-span-2" label="Observações">
                  <Textarea value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
                </Field>
              </div>

              <Separator />

              <div className="grid grid-cols-1 gap-4">
                <div>
                  <h3 className="text-lg font-semibold">Parâmetros do robô</h3>
                  <p className="text-sm text-slate-500 dark:text-zinc-400">
                    Esses valores serão usados automaticamente a cada execução agendada.
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {(selectedRobot?.schema?.fields ?? []).map((field) => (
                    <FieldRenderer
                      key={field.name}
                      field={field}
                      robotId={selectedRobot?.id ?? ''}
                      value={draft.parameters[field.name]}
                      onChange={(value) =>
                        setDraft((current) => ({
                          ...current,
                          parameters: { ...current.parameters, [field.name]: value },
                        }))
                      }
                    />
                  ))}
                </div>
              </div>

              {(selectedRobot?.schema?.fileInputs ?? []).length > 0 ? (
                <div className="grid grid-cols-1 gap-4">
                  <div className="flex items-center gap-2">
                    <Upload className="h-4 w-4 text-slate-500 dark:text-zinc-400" />
                    <h3 className="text-lg font-semibold">Arquivos base do agendamento</h3>
                  </div>
                  <p className="text-sm text-slate-500 dark:text-zinc-400">
                    Os arquivos enviados aqui ficam vinculados ao agendamento e serão usados automaticamente.
                  </p>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {(selectedRobot?.schema?.fileInputs ?? []).map((fileInput) => (
                      <Field key={fileInput.name} label={fileInput.label} hint={fileInput.helperText}>
                        <Input
                          type="file"
                          multiple={fileInput.multiple}
                          accept={fileInput.accept}
                          onChange={(e) =>
                            setTemplateFiles((current) => ({
                              ...current,
                              [fileInput.name]: Array.from(e.target.files ?? []),
                            }))
                          }
                        />
                      </Field>
                    ))}
                  </div>
                  {selectedTask?.templateFiles && selectedTask.templateFiles.length > 0 ? (
                    <div className="rounded-2xl border border-slate-200 px-4 py-3 text-sm text-slate-600 dark:border-slate-800 dark:text-zinc-300">
                      Arquivos atualmente salvos: {selectedTask.templateFiles.join(', ')}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {user?.role === 'admin' ? (
                <>
                  <Separator />
                  <div className="grid grid-cols-1 gap-4">
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-slate-500 dark:text-zinc-400" />
                      <h3 className="text-lg font-semibold">Verificação por tempo</h3>
                    </div>
                    <p className="text-sm text-slate-500 dark:text-zinc-400">
                      Deixe os três em branco para &quot;sem verificação&quot; (só o e-mail de erro comum). Os tempos contam a partir do
                      início da execução. Em T0 e T1 a Inovação recebe um e-mail avisando que ainda está rodando; em T2 a execução é
                      cancelada e reiniciada do começo (uma única vez). Se o reinício também não terminar, sai um e-mail final.
                    </p>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <Field label="T0 — 1º aviso (min desde o início)">
                        <Input
                          inputMode="numeric"
                          placeholder="ex.: 20"
                          value={draft.verifyT0}
                          onChange={(e) => setDraft({ ...draft, verifyT0: e.target.value.replace(/\D/g, '') })}
                        />
                      </Field>
                      <Field label="T1 — 2º aviso (min depois do T0)">
                        <Input
                          inputMode="numeric"
                          placeholder="ex.: 15"
                          value={draft.verifyT1}
                          onChange={(e) => setDraft({ ...draft, verifyT1: e.target.value.replace(/\D/g, '') })}
                        />
                      </Field>
                      <Field label="T2 — cancelar e reiniciar (min depois do T1)">
                        <Input
                          inputMode="numeric"
                          placeholder="ex.: 10"
                          value={draft.verifyT2}
                          onChange={(e) => setDraft({ ...draft, verifyT2: e.target.value.replace(/\D/g, '') })}
                        />
                      </Field>
                    </div>
                    {[draft.verifyT0, draft.verifyT1, draft.verifyT2].every((v) => v.trim() === '') ? (
                      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 px-4 py-3 dark:border-slate-800">
                        <label className="flex items-center gap-3 text-sm font-medium">
                          <input
                            type="checkbox"
                            className="h-4 w-4"
                            checked={draft.limitEnabled}
                            onChange={(e) => setDraft({ ...draft, limitEnabled: e.target.checked })}
                          />
                          Definir um teto de tempo
                        </label>
                        <p className="text-sm text-slate-500 dark:text-zinc-400">
                          Sem teto, se o robô travar ele segura a fila. Com teto, passou desse tempo rodando a execução é cancelada e a
                          Inovação recebe um e-mail (sem reiniciar).
                        </p>
                        {draft.limitEnabled ? (
                          <Field label="Teto de tempo (minutos desde o início)">
                            <Input
                              inputMode="numeric"
                              placeholder="ex.: 60"
                              value={draft.limitMinutes}
                              onChange={(e) => setDraft({ ...draft, limitMinutes: e.target.value.replace(/\D/g, '') })}
                            />
                          </Field>
                        ) : null}
                      </div>
                    ) : (
                      <p className="text-sm text-slate-500 dark:text-zinc-400">Com T0, T1 e T2 preenchidos, o T2 já é o teto de tempo.</p>
                    )}
                    {(() => {
                      const [a, b, c] = [draft.verifyT0, draft.verifyT1, draft.verifyT2].map((v) => Number(v));
                      if (![a, b, c].every((n) => Number.isInteger(n) && n >= 1)) return null;
                      const start = draft.timesOfDay[0] || '--:--';
                      return (
                        <p className="rounded-2xl border border-slate-200 px-4 py-3 text-sm text-slate-600 dark:border-slate-800 dark:text-zinc-300">
                          Exemplo: se começar às {start}, avisa às {clockPlus(start, a)} (T0) e às {clockPlus(start, a + b)} (T1), e às{' '}
                          {clockPlus(start, a + b + c)} (T2) cancela e reinicia. Se o reinício também passar de {a + b + c} min, é
                          cancelado de vez.
                        </p>
                      );
                    })()}
                  </div>
                  <Separator />
                  <div className="grid grid-cols-1 gap-4">
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-slate-500 dark:text-zinc-400" />
                      <h3 className="text-lg font-semibold">Depende de outro agendamento?</h3>
                    </div>
                    <p className="text-sm text-slate-500 dark:text-zinc-400">
                      Quando escolhido, esta execução entra na fila no seu horário mas só começa depois que o agendamento indicado
                      terminar com sucesso (incluindo o reinício dele). Se ele terminar de outro jeito, esta execução é pulada naquele
                      ciclo, para não usar dados antigos. Execuções manuais nunca ficam presas. Só aparecem agendamentos com
                      verificação por tempo ou teto de tempo.
                    </p>
                    <Field label="Depende de">
                      <select
                        className="flex h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-400 focus:ring-4 focus:ring-sky-100 dark:border-[#2b2b31] dark:bg-[#0f0f10] dark:text-zinc-100 dark:focus:ring-sky-900/35"
                        value={draft.dependsOn}
                        onChange={(e) => setDraft({ ...draft, dependsOn: e.target.value })}
                      >
                        <option value="">Nenhum (roda no seu horário)</option>
                        {tasks
                          .filter((t) => t.id !== draft.id)
                          .map((t) => (
                            <option key={t.id} value={t.id} disabled={!hasTimeLimit(t) && t.id !== draft.dependsOn}>
                              {t.name} — {t.robot?.name ?? 'automação'}
                              {hasTimeLimit(t) ? '' : ' (sem limite de tempo)'}
                            </option>
                          ))}
                      </select>
                    </Field>
                  </div>
                  <Separator />
                  <div className="grid grid-cols-1 gap-4">
                    <div className="flex items-center gap-2">
                      <Users className="h-4 w-4 text-slate-500 dark:text-zinc-400" />
                      <h3 className="text-lg font-semibold">Destinatários do resultado</h3>
                    </div>

                    <p className="text-sm text-slate-500 dark:text-zinc-400">
                      Quem receberá notificação com os arquivos gerados a cada execução.
                    </p>
                    <Field label="Escopo">
                      <select
                        className="flex h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-400 focus:ring-4 focus:ring-sky-100 dark:border-[#2b2b31] dark:bg-[#0f0f10] dark:text-zinc-100 dark:focus:ring-sky-900/35"
                        value={draft.recipientScope}
                        onChange={(e) =>
                          setDraft({ ...draft, recipientScope: e.target.value as Draft['recipientScope'], recipientDepartments: [], recipientUserIds: [] })
                        }
                      >
                        <option value="none">Somente o criador (sem notificações)</option>
                        <option value="all">Todos os usuários ativos</option>
                        <option value="departments">Por departamento</option>
                        <option value="specific">Usuários específicos</option>
                      </select>
                    </Field>

                    {draft.recipientScope === 'departments' ? (
                      <div className="grid grid-cols-1 gap-2">
                        <p className="text-sm font-medium">Selecione os departamentos</p>
                        <div className="flex flex-wrap gap-2">
                          {departments.filter((d) => d.isActive).map((dept) => {
                            const checked = draft.recipientDepartments.includes(dept.slug as Department);
                            return (
                              <label
                                key={dept.slug}
                                className={[
                                  'flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm transition',
                                  checked
                                    ? 'border-sky-300 bg-sky-50 text-sky-700 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-300'
                                    : 'border-slate-200 bg-white text-slate-700 dark:border-[#2b2b31] dark:bg-[#111113] dark:text-zinc-300',
                                ].join(' ')}
                              >
                                <input
                                  type="checkbox"
                                  className="sr-only"
                                  checked={checked}
                                  onChange={(e) => {
                                    const val = dept.slug as Department;
                                    setDraft((cur) => ({
                                      ...cur,
                                      recipientDepartments: e.target.checked
                                        ? [...cur.recipientDepartments, val]
                                        : cur.recipientDepartments.filter((d) => d !== val),
                                    }));
                                  }}
                                />
                                {dept.name}
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}

                    {draft.recipientScope === 'specific' ? (
                      <div className="grid grid-cols-1 gap-2">
                        <p className="text-sm font-medium">Selecione os usuários</p>
                        <div className="max-h-48 overflow-y-auto rounded-2xl border border-slate-200 dark:border-[#2b2b31]">
                          {allUsers.filter((u) => u.isActive).map((u) => {
                            const checked = draft.recipientUserIds.includes(u.id);
                            return (
                              <label
                                key={u.id}
                                className="flex cursor-pointer items-center gap-3 border-b border-slate-100 px-4 py-3 last:border-0 hover:bg-slate-50 dark:border-[#2b2b31] dark:hover:bg-[#18181b]"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) => {
                                    setDraft((cur) => ({
                                      ...cur,
                                      recipientUserIds: e.target.checked
                                        ? [...cur.recipientUserIds, u.id]
                                        : cur.recipientUserIds.filter((id) => id !== u.id),
                                    }));
                                  }}
                                />
                                <div className="min-w-0">
                                  <div className="truncate text-sm font-medium">{u.name}</div>
                                  <div className="truncate text-xs text-slate-400">{u.email}</div>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}
                  </div>

                  <Separator />

                  <div className="grid grid-cols-1 gap-4">
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-slate-500 dark:text-zinc-400" />
                      <h3 className="text-lg font-semibold">Crédito de tempo ganho</h3>
                    </div>
                    <p className="text-sm text-slate-500 dark:text-zinc-400">
                      Defina a quem será atribuído o tempo economizado por este agendamento nos relatórios.
                    </p>
                    <Field label="Atribuir tempo ganho para">
                      <select
                        className="flex h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-400 focus:ring-4 focus:ring-sky-100 dark:border-[#2b2b31] dark:bg-[#0f0f10] dark:text-zinc-100 dark:focus:ring-sky-900/35"
                        value={draft.creditMode}
                        onChange={(e) =>
                          setDraft({ ...draft, creditMode: e.target.value as Draft['creditMode'], creditUserIds: [], creditDepartment: '' })
                        }
                      >
                        <option value="creator">Criador do agendamento</option>
                        <option value="users">Usuários específicos (divisão igual)</option>
                        <option value="department">Departamento específico</option>
                      </select>
                    </Field>

                    {draft.creditMode === 'users' ? (
                      <div className="grid grid-cols-1 gap-2">
                        <p className="text-sm font-medium">Selecione os usuários que receberão crédito</p>
                        <div className="max-h-48 overflow-y-auto rounded-2xl border border-slate-200 dark:border-[#2b2b31]">
                          {allUsers.filter((u) => u.isActive).map((u) => {
                            const checked = draft.creditUserIds.includes(u.id);
                            return (
                              <label
                                key={u.id}
                                className="flex cursor-pointer items-center gap-3 border-b border-slate-100 px-4 py-3 last:border-0 hover:bg-slate-50 dark:border-[#2b2b31] dark:hover:bg-[#18181b]"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) => {
                                    setDraft((cur) => ({
                                      ...cur,
                                      creditUserIds: e.target.checked
                                        ? [...cur.creditUserIds, u.id]
                                        : cur.creditUserIds.filter((id) => id !== u.id),
                                    }));
                                  }}
                                />
                                <div className="min-w-0">
                                  <div className="truncate text-sm font-medium">{u.name}</div>
                                  <div className="truncate text-xs text-slate-400">{u.email}</div>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                        {draft.creditUserIds.length > 1 ? (
                          <p className="text-xs text-slate-400 dark:text-zinc-500">
                            Tempo dividido igualmente entre {draft.creditUserIds.length} usuários.
                          </p>
                        ) : null}
                      </div>
                    ) : null}

                    {draft.creditMode === 'department' ? (
                      <Field label="Departamento">
                        <select
                          className="flex h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-400 focus:ring-4 focus:ring-sky-100 dark:border-[#2b2b31] dark:bg-[#0f0f10] dark:text-zinc-100 dark:focus:ring-sky-900/35"
                          value={draft.creditDepartment}
                          onChange={(e) => setDraft({ ...draft, creditDepartment: e.target.value })}
                        >
                          <option value="">Selecione um departamento</option>
                          {departments.filter((d) => d.isActive).map((dept) => (
                            <option key={dept.slug} value={dept.slug}>{dept.name}</option>
                          ))}
                        </select>
                      </Field>
                    ) : null}
                  </div>
                </>
              ) : null}

              <div className="flex flex-wrap justify-between gap-3">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={draft.isActive}
                    onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })}
                  />
                  Agendamento ativo
                </label>

                <div className="flex gap-3">
                  <Button disabled={isSaving} onClick={handleSave}>
                    {isSaving ? 'Salvando...' : 'Salvar agendamento'}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          </>
          ) : (
            <Card className="rounded-3xl">
              <CardContent className="grid grid-cols-1 justify-items-center gap-3 py-16 text-center">
                <div className="grid h-12 w-12 place-items-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-[#18181b] dark:text-zinc-500">
                  <Calendar className="h-6 w-6" />
                </div>
                <div className="grid gap-1">
                  <p className="font-medium text-slate-900 dark:text-white">Nenhum agendamento selecionado</p>
                  <p className="text-sm text-slate-500 dark:text-zinc-400">
                    Escolha um agendamento à esquerda para editar, ou crie um novo.
                  </p>
                </div>
                <Button className="mt-2" onClick={startCreating}>
                  <Plus className="mr-2 h-4 w-4" />
                  Novo agendamento
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function FieldRenderer({
  field,
  robotId,
  value,
  onChange,
}: {
  field: RobotSchemaField;
  robotId: string;
  value: string | boolean | undefined;
  onChange: (value: string | boolean) => void;
}) {
  const className =
    field.type === 'textarea' || field.type === 'radio' || field.type === 'checkbox' || field.type === 'serverpath'
      ? 'md:col-span-2'
      : '';

  if (field.type === 'serverpath') {
    return (
      <Field className={className} label={field.label} hint={field.helperText}>
        <ServerPathPicker
          robotId={robotId}
          field={field}
          value={String(value ?? field.defaultValue ?? '')}
          onChange={(next) => onChange(next)}
        />
      </Field>
    );
  }

  if (field.type === 'textarea') {
    return (
      <Field className={className} label={field.label}>
        <Textarea value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
      </Field>
    );
  }

  if (field.type === 'select') {
    return (
      <Field label={field.label}>
        <select
          className="flex h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-sky-400 focus:ring-4 focus:ring-sky-100 dark:border-[#2b2b31] dark:bg-[#0f0f10] dark:text-zinc-100 dark:focus:ring-sky-900/35"
          value={String(value ?? field.defaultValue ?? field.options?.[0] ?? '')}
          onChange={(e) => onChange(e.target.value)}
        >
          {(field.options ?? []).map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </Field>
    );
  }

  if (field.type === 'radio') {
    return (
      <Field className={className} label={field.label}>
        <div className="flex flex-wrap gap-3">
          {(field.options ?? []).map((option) => (
            <label key={option} className="flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-3 text-sm dark:border-slate-700">
              <input
                type="radio"
                name={field.name}
                checked={String(value ?? field.defaultValue ?? '') === option}
                onChange={() => onChange(option)}
              />
              {option}
            </label>
          ))}
        </div>
      </Field>
    );
  }

  if (field.type === 'checkbox') {
    return (
      <Field className={className} label={field.label}>
        <label className="flex items-center gap-3 rounded-xl border border-slate-200 px-4 py-3 text-sm dark:border-slate-700">
          <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />
          Ativar
        </label>
      </Field>
    );
  }

  return (
    <Field label={field.label}>
      <Input
        type={field.type || 'text'}
        value={String(value ?? field.defaultValue ?? '')}
        onChange={(e) => onChange(e.target.value)}
        placeholder={field.placeholder}
      />
    </Field>
  );
}

/** A última execução deste agendamento deu erro (ou o disparo falhou): é o que pinta a bolinha de vermelho. */
function taskHasFailed(task: ScheduledTask): boolean {
  return task.lastExecutionStatus === 'error' || Boolean(task.lastError);
}

function taskDot(task: ScheduledTask): { color: string; label: string } {
  if (taskHasFailed(task)) return { color: 'bg-rose-500', label: 'A última execução deu erro' };
  if (!task.isActive) return { color: 'bg-amber-400', label: 'Agendamento pausado' };
  return { color: 'bg-emerald-500', label: 'Agendamento ativo' };
}

function formatRunDuration(startedAt?: string | null, finishedAt?: string | null): string | null {
  if (!startedAt || !finishedAt) return null;
  const total = Math.max(0, Math.round((new Date(finishedAt).getTime() - new Date(startedAt).getTime()) / 1000));
  if (total < 60) return `${total} s`;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return `${hours} h ${minutes} min`;
  return seconds > 0 ? `${minutes} min ${seconds} s` : `${minutes} min`;
}

function timeAgo(value?: string | null): string {
  if (!value) return '';
  const diff = Date.now() - new Date(value).getTime();
  if (diff < 0) return '';
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'agora há pouco';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  return `há ${days} dia${days === 1 ? '' : 's'}`;
}

function shortChecks(task: ScheduledTask): string {
  const { verifyT0Minutes: a, verifyT1Minutes: b, verifyT2Minutes: c } = task;
  if (a == null || b == null || c == null) {
    return task.maxRuntimeMinutes != null ? `Sem verificação · teto de ${task.maxRuntimeMinutes} min` : 'Sem verificação';
  }
  return `T0 ${a} min · T1 +${b} · T2 +${c}`;
}

const SUMMARY_TONES = {
  error: { box: 'border-rose-200 bg-rose-50/60 dark:border-rose-500/30 dark:bg-rose-950/20', icon: 'bg-rose-100 text-rose-600 dark:bg-rose-950 dark:text-rose-300', title: 'text-rose-700 dark:text-rose-300' },
  running: { box: 'border-sky-200 bg-sky-50/60 dark:border-sky-500/30 dark:bg-sky-950/20', icon: 'bg-sky-100 text-sky-600 dark:bg-sky-950 dark:text-sky-300', title: 'text-sky-700 dark:text-sky-300' },
  ok: { box: 'border-emerald-200 bg-emerald-50/50 dark:border-emerald-500/25 dark:bg-emerald-950/15', icon: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-300', title: 'text-emerald-700 dark:text-emerald-300' },
  idle: { box: 'border-slate-200 dark:border-slate-800', icon: 'bg-slate-100 text-slate-500 dark:bg-[#18181b] dark:text-zinc-400', title: 'text-slate-700 dark:text-zinc-200' },
} as const;

/** Resumo no topo do agendamento aberto: como foi a última execução (com o erro, se houve), próximos passos e o botão "Rodar agora". */
function TaskSummary({
  task,
  allTasks,
  departmentsLabel,
  canRun,
  confirming,
  running,
  onAskRun,
  onCancelRun,
  onRun,
}: {
  task: ScheduledTask;
  allTasks: ScheduledTask[];
  departmentsLabel: string;
  canRun: boolean;
  confirming: boolean;
  running: boolean;
  onAskRun: () => void;
  onCancelRun: () => void;
  onRun: () => void;
}) {
  const last = task.lastExecution ?? null;
  const status = last?.status ?? task.lastExecutionStatus ?? null;
  const failed = taskHasFailed(task);
  const busy = status === 'queued' || status === 'running';

  const view = failed
    ? { tone: 'error' as const, Icon: CircleAlert, title: status === 'error' ? 'Última execução com erro' : 'Problema no último disparo' }
    : status === 'running'
      ? { tone: 'running' as const, Icon: LoaderCircle, title: 'Rodando agora' }
      : status === 'queued'
        ? { tone: 'running' as const, Icon: Clock, title: 'Na fila para rodar' }
        : status === 'success'
          ? { tone: 'ok' as const, Icon: CircleCheck, title: 'Última execução concluída' }
          : status === 'canceled'
            ? { tone: 'idle' as const, Icon: CircleAlert, title: 'Última execução cancelada' }
            : { tone: 'idle' as const, Icon: Clock, title: 'Ainda não executou' };
  const tone = SUMMARY_TONES[view.tone];
  const when = last ? (last.finishedAt ?? last.startedAt ?? last.createdAt) : task.lastRunAt;
  const duration = formatRunDuration(last?.startedAt, last?.finishedAt);
  const errorText = status === 'error' ? last?.errorMessage?.trim() : '';

  return (
    <Card className={cn('rounded-3xl', tone.box)}>
      <CardContent className="grid gap-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className={cn('grid h-10 w-10 flex-shrink-0 place-items-center rounded-2xl', tone.icon)}>
              <view.Icon className={cn('h-5 w-5', status === 'running' && !failed && 'animate-spin')} />
            </div>
            <div className="min-w-0">
              <p className={cn('text-base font-semibold leading-tight', tone.title)}>{view.title}</p>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                {when ? `${formatDate(when)} · ${timeAgo(when)}` : 'Nenhuma execução registrada'}
                {duration ? ` · durou ${duration}` : ''}
                {last && last.attempt > 1 ? ` · ${last.attempt}ª tentativa (reinício automático)` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {last ? (
              <Button asChild variant="outline" size="sm">
                <Link to={`/executions/${last.id}`}>Abrir última execução</Link>
              </Button>
            ) : null}
            {canRun ? (
              confirming ? (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-[#0f0f10]">
                  <span className="text-slate-600 dark:text-zinc-300">Rodar agora com os dados salvos? Conta como execução do agendamento.</span>
                  <Button size="sm" disabled={running} onClick={onRun}>
                    {running ? 'Enviando...' : 'Sim, rodar'}
                  </Button>
                  <Button size="sm" variant="outline" disabled={running} onClick={onCancelRun}>
                    Cancelar
                  </Button>
                </div>
              ) : (
                <Button size="sm" disabled={busy} title={busy ? 'A última execução ainda está na fila ou rodando.' : undefined} onClick={onAskRun}>
                  <Play className="mr-1.5 h-3.5 w-3.5" />
                  Rodar agora
                </Button>
              )
            ) : null}
          </div>
        </div>

        {errorText ? (
          <div className="rounded-2xl border border-rose-200 bg-white px-4 py-3 text-sm dark:border-rose-500/30 dark:bg-[#0f0f10]">
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-rose-600 dark:text-rose-400">Motivo do erro</p>
            <p className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-slate-800 dark:text-zinc-100">{errorText}</p>
          </div>
        ) : null}
        {task.lastError ? (
          <div className="rounded-2xl border border-amber-200 bg-white px-4 py-3 text-sm dark:border-amber-500/30 dark:bg-[#0f0f10]">
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-600 dark:text-amber-400">Problema ao disparar</p>
            <p className="whitespace-pre-wrap break-words text-slate-800 dark:text-zinc-100">{task.lastError}</p>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
          <SummaryTile label="Próxima execução">
            {task.isActive ? (
              <>
                <span>{formatDate(task.nextRunAt)}</span>
                <CountdownLabel task={task} />
              </>
            ) : (
              <span>{task.frequency === 'once' ? 'Agendamento finalizado' : 'Pausado'}</span>
            )}
          </SummaryTile>
          <SummaryTile label="Verificação por tempo">
            <span>{shortChecks(task)}</span>
          </SummaryTile>
          <SummaryTile label="Depende de">
            <span>{describeDependency(task, allTasks)}</span>
          </SummaryTile>
          <SummaryTile label="Solicitante" className="sm:col-span-2 xl:col-span-3">
            <span>{task.user.name} <span className="font-normal text-slate-500 dark:text-zinc-400">({task.user.email})</span></span>
            {departmentsLabel ? <span className="text-xs font-normal text-slate-500 dark:text-zinc-400">{departmentsLabel}</span> : null}
          </SummaryTile>
        </div>
      </CardContent>
    </Card>
  );
}

function SummaryTile({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn('grid content-start gap-0.5 rounded-2xl border border-slate-200 bg-white/70 px-4 py-2.5 text-sm font-medium dark:border-slate-800 dark:bg-white/[0.02]', className)}>
      <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400 dark:text-zinc-500">{label}</span>
      {children}
    </div>
  );
}

function CountdownLabel({ task }: { task: ScheduledTask }) {
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <span className="text-xs text-slate-500 dark:text-zinc-400">
      {countdownLabel(task, nowTick)}
    </span>
  );
}

function emptyDraft(): Draft {
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  return {
    name: '',
    robotId: '',
    frequency: 'once',
    timesOfDay: ['09:00'],
    startDate: `${yyyy}-${mm}-${dd}`,
    dayOfWeek: '1',
    dayOfMonth: '1',
    notes: '',
    isActive: true,
    parameters: {},
    recipientScope: 'none',
    recipientDepartments: [],
    recipientUserIds: [],
    creditMode: 'creator',
    creditUserIds: [],
    creditDepartment: '',
    verifyT0: '',
    verifyT1: '',
    verifyT2: '',
    limitEnabled: false,
    limitMinutes: '',
    dependsOn: '',
  };
}

// O agendamento tem alguma forma de limite de tempo (T0/T1/T2 ou teto)? Condição para outro depender dele.
function hasTimeLimit(task: ScheduledTask): boolean {
  const t = [task.verifyT0Minutes, task.verifyT1Minutes, task.verifyT2Minutes];
  return t.every((v) => v != null) || task.maxRuntimeMinutes != null;
}

// Hora do dia (HH:mm) somada a minutos, para o exemplo da verificação por tempo. "+1 dia" quando passa da meia-noite.
function clockPlus(time: string, minutes: number): string {
  const match = /^(\d{2}):(\d{2})$/.exec(time);
  if (!match) return '--:--';
  const total = Number(match[1]) * 60 + Number(match[2]) + minutes;
  const day = Math.floor(total / 1440);
  const rest = ((total % 1440) + 1440) % 1440;
  const label = `${String(Math.floor(rest / 60)).padStart(2, '0')}:${String(rest % 60).padStart(2, '0')}`;
  return day > 0 ? `${label} (+${day} dia)` : label;
}

function describeDependency(task: ScheduledTask, all: ScheduledTask[]): string {
  if (!task.dependsOnTaskId) return 'Nenhuma';
  const target = all.find((t) => t.id === task.dependsOnTaskId);
  return target ? `Espera "${target.name}" terminar` : 'Outro agendamento';
}

function toDateInputValue(value?: string | null) {
  if (!value) return emptyDraft().startDate;
  const date = new Date(value);
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function todayDateInputValue() {
  return emptyDraft().startDate;
}

function countdownLabel(task: ScheduledTask, nowTick: number) {
  if (!task.isActive) {
    if (task.frequency === 'once') {
      if (task.lastExecutionStatus === 'canceled') return 'Última execução cancelada';
      if (task.lastExecutionStatus === 'error') return 'Última execução com erro';
      if (task.lastExecutionStatus === 'success') return 'Execução concluída';
      if (task.lastExecutionStatus === 'running') return 'Execução em andamento';
      if (task.lastExecutionStatus === 'queued') return 'Execução em fila';
      return 'Agendamento finalizado';
    }
    return 'Agendamento pausado';
  }

  const diff = new Date(task.nextRunAt).getTime() - nowTick;
  if (diff <= 0) {
    return 'Executando em instantes';
  }

  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;

  if (days > 0) {
    return `Falta ${days}d ${hours}h`;
  }

  return `Falta ${hours}h ${minutes}m ${seconds}s`;
}

function normalizeParameters(value: Record<string, unknown>) {
  return Object.entries(value).reduce<Record<string, string | boolean>>(
    (acc, [key, item]) => {
      if (typeof item === 'boolean') {
        acc[key] = item;
      } else if (item != null) {
        acc[key] = String(item);
      }
      return acc;
    },
    {},
  );
}

function frequencyLabel(value: Draft['frequency']) {
  return {
    once: 'Uma vez',
    daily: 'Diário',
    weekly: 'Semanal',
    monthly: 'Mensal',
  }[value];
}
