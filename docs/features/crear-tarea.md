# Crear una tarea

## Resumen

El usuario escribe una descripción en el input de nueva tarea, opcionalmente le suma etiquetas y una fecha límite, y la tarea aparece en la **primera columna**, posicionada según la prioridad de su etiqueta. Es el único punto de entrada de tareas nuevas al tablero (mover y devolver del archivo reusan otras piezas). 

Funciona igual con o sin cuenta: sin sesión persiste en `localStorage`, con sesión hace full-sync contra la DB.

- **Código:** `web-app/src/features/tasks/` — `model/task.ts` (`getNewTask`,
  validaciones), `ui/taskList/components/AddNewTaskInput.tsx` (el input),
  `ui/taskList/useCase/addTask.ts` (`addTaskInFirstColumn`),
  `ui/taskList/models/taskListInEachColumn.ts` (límite por columna),
  `ui/taskList/models/sortListOfTasksInColumnsByPriority.ts`,
  `ui/taskList/useCase/addChangeToTaskTimelineHistory.ts`,
  `hooks/useTaskBoardQuery.tsx` (`updateTaskBoard`), `api/actions/saveTaskBoard.ts`.
- **Alcance:** alta de una tarea en la primera columna con descripción,
  etiquetas seleccionadas y fecha límite opcional; validación de descripción y
  del límite de la columna; ordenamiento por prioridad; primer entrada en el
  `timelineHistory`.
- **Fuera de alcance:** crear en otra columna que no sea la primera; editar la
  tarea ya creada (descripción, quitar/editar fecha); mover y archivar (features
  aparte). La fecha límite tiene su propio doc: `fecha-limite-tareas.md`.

## Diagrama C4 — código

![Diagrama C4 (código) de la feature de crear una tarea](../diagramas/crear-tarea-c4.svg)

Fuente editable: `docs/diagramas/crear-tarea-c4.html` (mismo estilo "UML class"
que el resto de `docs/diagramas/`; re-exportar el `.svg` tras editar el
`.html`). Fuera del diagrama por presupuesto: `TeaxtareaWithActions` (hospeda
el input y el `dateControl`), `TagGroupSelect` / `useUserSelectedTags` (aportan
`tags`), `useGetColumnNameFromPosition` (nombre de la 1ª columna para el
historial) y `joinTaskListsAndTaskBoard` (merge de la lista de columnas con el
`TaskBoard` dentro de `updateTaskBoard`).

Flujo: `AddNewTaskInput.handleClick` → `getNewTask({ descriptionText, dueDate? })`
(valida) → arma la tarea con `tags` (del `useTagStore`) y `timelineHistory`
(`addChangeToTaskTimelineHistory`) → `addTaskInFirstColumn` (append a la
columna 0 + `isThisTaskListWithinTheLimit`) → `sortListOfTasksInColumnsByPriority`
→ `updateTaskBoard` (react-query, optimista) → `saveTaskBoard`
(`localStorage` invitado / server action full-sync con sesión).

## Modelo / lógica

### `getNewTask({ descriptionText, dueDate? }) → taskModel`

`model/task.ts`, pura (test `model/task.test.ts`). Borde del modelo, no confía
solo en la UI:

- descripción vacía o solo espacios (`isThisTaskDescriptionValid`) →
  `throw new BusinessError('No se puede crear una tarea sin descripción.')`.
- `descriptionText.length > 200` → `throw new BusinessError('El texto es demasiado largo.')`.
- `id`: `crypto.randomUUID()`.
- `dueDate` (opcional): si viene y `!isValidDueDate(dueDate)` →
  `BusinessError('La fecha límite no es válida.')`. Detalle en `fecha-limite-tareas.md`.

No agrega `tags` ni `timelineHistory`: eso lo compone `AddNewTaskInput` antes
de llamar al use case.

### `addTaskInFirstColumn({ taskListInEachColumn, task }) → TaskListInEachColumn`

`ui/taskList/useCase/addTask.ts`, pura (test `addTask.test.ts`). Hace `map`
inmutable de las columnas y appendea `task` a la columna 0. Después llama a
`isThisTaskListWithinTheLimit({ taskList: nuevaColumna0 })`.

> `addTaskInTheLastColumn` vive en el mismo archivo pero es para devolver una
> tarea del archivo al tablero (feature `archived-tasks`), no para crear.

### `isThisTaskListWithinTheLimit({ taskList }) → true`

`ui/taskList/models/taskListInEachColumn.ts`. `TASK_LIST_LIMIT = 15`. Si
`taskList.length > 15` → `throw new BusinessError('La columna esta llena.')`.
El mismo guard lo usan `moveThisTask` y `moveThisTaskToThisColumn`.

- **2026-09-09:** el límite pasó de **10 a 15** (este cambio). Un solo lugar,
  todos los callers de tareas por columna rutean por acá.
- El chequeo es `> LIMIT`, no `>= LIMIT`: la columna admite hasta 15 tareas y
  el intento nº 16 lanza.
- El error es un string literal en `BusinessError`, no una clave i18n;
  `getErrorMessageForTheUser` lo devuelve tal cual al `toast`.

### `sortListOfTasksInColumnsByPriority(listOfTasksInColumns)`

`ui/taskList/models/`. Ordena cada columna por la prioridad más alta de sus
tags (`sortTasksByPriority`). Una tarea sin etiqueta queda al final de la
columna. Se corre sobre el resultado de `addTaskInFirstColumn`, así la tarea
nueva cae en su lugar y no siempre arriba.

### `addChangeToTaskTimelineHistory({ task, columnName }) → TaskTimelineHistory`

`ui/taskList/useCase/`. Primera entrada del registro de la tarjeta: `{ date:
new Date(), columnName }`. `columnName` viene de `useGetColumnNameFromPosition('1')`.
Si es `undefined`/`null`/`''` lanza `BusinessError`. No duplica si el último
cambio ya es esa misma columna.

### Reglas de negocio (resumen)

| Regla | Dónde se aplica |
| --- | --- |
| Descripción obligatoria, no vacía | `getNewTask` / `isThisTaskDescriptionValid` |
| Descripción ≤ 200 caracteres | `getNewTask` |
| Máximo 15 tareas por columna | `isThisTaskListWithinTheLimit` |
| Se crea solo en la primera columna | `addTaskInFirstColumn` (no hay otra vía) |
| Posición según prioridad de etiqueta | `sortListOfTasksInColumnsByPriority` |
| Fecha límite opcional y válida | `getNewTask` → `isValidDueDate` |

## Persistencia y modelo

- **Tipo:** `taskModel` en `model/task.ts` — `{ id, descriptionText, dueDate?,
  tags?, notesAndComments?, timelineHistory? }`. Al crear se setean `id`,
  `descriptionText`, y opcionalmente `tags`, `timelineHistory`, `dueDate`.
- **No hay campo ni migración nueva por este cambio:** el límite de 15 vive en
  una constante de front (`TASK_LIST_LIMIT`), no en el schema.
- **Prisma:** `model Task` ya existe (`descriptionText`, `columnId`, `order`,
  `dueDate?`, `tags Json?`, `notesAndComments?`, `timelineHistory Json?`). Sin
  cambios.
- **Modo invitado:** el tablero entero viaja como JSON en `localStorage`
  (`LocalStorageTaskListInEachColumnRepository`). La tarea nueva no necesita
  mapeo extra.
- **Con sesión:** `updateTaskBoard` → `saveTaskBoard` server action, que hace
  **full-sync** del snapshot (`tx.task.upsert` por tarea, borra las que no
  están). No hay endpoint granular de "crear tarea" en uso.
- **Guarda contra vaciado accidental (2026-09-17):** `updateTaskBoard`
  (`hooks/useTaskBoardQuery.tsx`) compara la cantidad total de tareas del
  snapshot previo (cache de React Query) contra el snapshot a persistir. Si el
  tablero tenía tareas y el nuevo snapshot las deja todas en cero, no llama al
  `mutate` real: muestra un `toast.warning` (mismo patrón que
  `useArchiveNote`, botón de acción) y solo persiste si el usuario confirma.
  Protege contra cualquier caller que arme el snapshot a partir de un
  `useTaskListInEachColumn()` vacío/incompleto (ver Tips/historia).
- **Sin tablero cargado no se guarda (2026-12-12):** si la cache de la key no
  tiene el tablero real, `updateTaskBoard` no guarda y muestra
  `task_board.not_loaded_error`. La query espera a que la sesión termine de
  cargar. `saveTaskBoard` rechaza los IDs placeholder (`todo`, `in_progress`,
  `done`) si el tablero ya tiene columnas persistidas; solo sirven para crear
  las columnas de un tablero sin ninguna.

## i18next

Clave nueva (2026-12-12): `task_board.not_loaded_error` — toast cuando se
intenta guardar el tablero antes de que cargue.

Las que toca el flujo de alta, en
`src/shared/i18n/es.json` y `en.json`:

- `new_task_placeholder` — "Nueva tarea..." / "New task..."
- `new_task_btn_title` — "Crear tarea" / "Create task"

El mensaje de columna llena (`"La columna esta llena."`) **no** pasa por
i18next: es el `message` del `BusinessError`, se muestra literal en el `toast`.

## Tips / historia

- **2026-12-12 — el "límite conocido" de abajo pasó: tablero reiniciado a 3 columnas por defecto.** Reporte de usuario logueado: abrió el navegador con Capo en una pestaña de fondo; al pasar a ella el tablero tenía 3 columnas llamadas `default_columns.todo` (y similares) sin tareas, en lugar de sus 4 columnas. Notas, limbo y archivo quedaron intactos. La pérdida era permanente (también en el celular).
  - **Causa raíz:** una escritura incremental (`TaskListInEachColumn`) con la cache del tablero vacía. `useTaskBoardQuery` caía a `emptyTaskBoard` (`getQueryData(...) ?? emptyTaskBoard`), lo unía a las listas y mandaba los IDs placeholder. `saveTaskBoard` los resuelve por posición: renombró las 3 primeras columnas con el nombre crudo (`default_columns.todo`), borró sus tareas y borró la 4ª columna por cascada. Los nombres sin traducir prueban que fue el camino incremental: el full-sync usa el tablero ya traducido por `select`. El guard de vaciado no actuó porque el tablero "previo" (el fallback) tenía 0 tareas. Además, la query no esperaba a la sesión: mientras cargaba, leía el tablero de invitado de `localStorage`.
  - **No reproducido:** qué disparó la escritura sin interacción del usuario. Todas las escrituras pasan por `updateTaskBoard`, así que el arreglo cubre cualquier caller.
  - **Fix:** el cliente no guarda sin el tablero real en cache, y la query espera a la sesión. El servidor rechaza los placeholders si el tablero ya tiene columnas (backstop, mismo criterio que `saveNotes.ts`).
  - Tests de regresión: `hooks/useTaskBoardQuery.test.tsx` (no persiste nada si el tablero no cargó) y `api/actions/saveTaskBoard.test.ts`.
- **2026-09-19 — el guard de vaciado de notas de arriba no cubría el `flush()` al cerrar el sheet.** Reporte de usuario: notas borradas de nuevo, esta vez sin corte de conexión. Reproducido: `NoteInput` inicializa su estado local (`notesValue`) en `''` al montar; si el sheet se cierra (`flush()`) antes de que termine el primer fetch de ese tablero, `notes` todavía es `null` pero `notesValue` ('') es distinto de `null`, así que `saveNotes` no cortaba por el chequeo de "sin cambios" — y el guard de `useNotesQuery.updateNotes` no lo frenaba tampoco: sin datos en cache todavía, `previousNotes` cae al mismo `defaultNotes` ('') que usaría un tablero genuinamente vacío, así que nunca ve "notas no vacías > nuevo valor vacío" y deja pasar el guardado.
  - **Fix:** `NoteInput.saveNotes` corta si `notes === null` (no cargó todavía), además del chequeo de "sin cambios" existente.
  - Test de regresión: `features/notes/ui/NoteInput.race.test.tsx`.
- **2026-09-19 — segunda recurrencia del mismo bug (arriba) → guard movido al server action, no solo al hook.** Dos incidentes reales en 2 días con el mismo patrón raíz (cache/estado local sin cargar ≡ "vacío" para el guard de turno) pero por *caminos de UI distintos* cada vez (auto-save con corte de conexión, después `flush()` al cerrar el sheet). Auditoría completa de `features/notes/`: mismo hallazgo en `useLibraryOfArchivedNotesQuery` (usa `initialData`, nunca distingue "no cargó" de "archivo vacío") sin ningún guard — `useArchiveNote` arma el archivo nuevo a partir de eso y `saveArchivedNotes` también es full-sync (`prisma.archive.upsert` reemplaza el JSON entero), así que archivar antes de que cargue el archivo real pisa/borra notas ya archivadas. No se pudo reproducir en runtime en esta sesión (mismo mecanismo que el bug de notas, por análisis de código).
  - **Fix:** guard movido al único lugar por el que pasan *todos* los
    callers, presentes y futuros — los server actions:
    - `saveNotes.ts`: si `notes` viene vacío y `allowEmpty` no vino en `true`,
      lee el registro existente; si tenía contenido, `throw BusinessError`
      antes del `upsert`. `allowEmpty` viaja desde `useNotesQuery.updateNotes`
      a través de `notesRepositoryFactory` → `NotesRepository.save` →
      `NextjsNotesRepository` hasta el action (antes se cortaba en el hook y
      nunca llegaba al server).
    - `saveArchivedNotes.ts`: si `notes.archive.length` es menor al del
      archivo ya persistido, `throw new Error(...)` (no `BusinessError`) — sin
      bypass, no existe feature que borre una nota archivada (solo
      `useArchiveNote` agrega), así que encoger siempre es un bug, nunca una
      acción intencional del usuario. Al no ser `BusinessError`,
      `getErrorMessageForTheUser` lo manda a `Sentry.captureException` y
      muestra el mensaje genérico — esto nunca debería pasar en uso normal, así
      que si pasa hay que enterarse por Sentry, no solo tapar el toast. Contraste
      con el guard de `saveNotes.ts`: ese sí tiene un camino legítimo
      (`allowEmpty` vía confirmación), por eso se queda en `BusinessError`
      (mensaje de negocio, no va a Sentry).
    - Los guards de cliente (`useNotesQuery`, el toast de confirmación) se
      mantienen igual: dan la UX de confirmación. El server action es el
      backstop que no se puede saltear agregando un nuevo caller en el
      cliente.
  - Tests de regresión: `api/actions/saveNotes.test.ts`,
    `api/actions/saveArchivedNotes.test.ts`.
  - **Límite conocido:** `useTaskBoardQuery` (ver 2026-09-17 abajo) tiene el
    mismo patrón (`emptyTaskBoard` como fallback de "no cargó") y solo tiene
    guard de cliente, no server-side. No se tocó en este cambio — mismo
    hallazgo, pendiente si vuelve a pasar ahí. (Pasó: ver 2026-12-12 arriba.)
- **2026-09-17 — el guard "no vaciar el tablero sin confirmar" bloqueaba
  borrar/archivar la última tarea.** El guard agregado a `updateTaskBoard`
  (ver Persistencia y modelo) no distinguía un snapshot full-sync de una
  actualización incremental: pedía confirmación también cuando el usuario
  borraba o archivaba la única tarea del tablero (acción intencional), lo que
  rompía los e2e de borrado/archivado (`task-archive`, `task-flow`,
  `local-storage`, `columns`).
  - **Fix:** el guard ahora solo aplica a snapshots full-sync (`TaskBoard`
    completo); un `TaskListInEachColumn` en cero no pide confirmación.
  - Test de regresión: `hooks/useTaskBoardQuery.test.tsx`.
- **2026-09-17 — el bug real que motivó el guard de arriba era en notas, no
  en tareas.** Reporte de usuario: las **notas** de un tablero específico
  desaparecieron coincidiendo con un corte de conexión; otros tableros de la
  misma cuenta quedaron intactos. El guard se había escrito en
  `useTaskBoardQuery` (tareas) en vez de en `useNotesQuery` (notas), que es
  donde ocurrió el incidente — `saveNotes` hace el mismo tipo de guardado
  full-sync (`prisma.note.upsert` reemplaza `content` entero) y no tenía
  ningún guard. Mecanismo reconstruido a partir del código (no se pudo
  reproducir en runtime en esta sesión), aplicable a cualquier hook con este
  patrón full-sync + corte de conexión:
  1. La query de datos del tablero (tareas o notas) devuelve `null`/vacío
     mientras esa key todavía no tiene datos exitosos en cache — típico de la
     primera carga en la sesión si esa carga falla (ej. sin conexión).
  2. El hook que deriva el snapshot local no distingue "no cargó todavía" de
     "el tablero no tiene datos": ante el valor nulo cae a un default vacío.
  3. Cualquier guardado (auto-save debounced de notas, acciones sobre tareas)
     arma su próximo snapshot a partir de ese default vacío y llama al
     `update*` correspondiente sin chequear si el dato había cargado.
  4. El `save*` server action hace **full-sync**: reemplaza/borra todo lo que
     no está en el snapshot recibido. Sin diff contra estado concurrente, sin
     chequeo de "esto vacía casi todo", sin confirmación.
  - **Fix:** mismo mecanismo agregado a `useNotesQuery.updateNotes`
    (`features/notes/hooks/`), con bypass (`allowEmpty`) para el vaciado
    intencional de `useArchiveNote`. Ver i18n `notes.empty_notes_warning` /
    `empty_notes_confirm_btn`.
  - Test de regresión: `features/notes/hooks/useNotesQuery.test.tsx`.
- **2026-09-09 — límite por columna 10 → 15.** Cambio de `TASK_LIST_LIMIT` en
  `ui/taskList/models/taskListInEachColumn.ts`. Ajustados los tests que
  llenaban la columna con 10 (`addTask.test.ts`, `moveTask.test.ts` → 15) y las
  menciones en `PRODUCT.md` y `docs/casos-de-uso.md`. El principio "Menos es
  foco" de `PRODUCT.md` sigue vigente, solo se subió el techo.
- **Decisión — un solo punto de alta.** No existe "crear en la columna N": la
  UI solo monta el input sobre la primera columna y `addTaskInFirstColumn` es
  el único use case de creación. Mantiene el modelo simple (Kanban de
  izquierda a derecha).
- **Decisión — `getNewTask` no compone `tags` ni `timelineHistory`.** La
  función de dominio solo valida y arma lo mínimo; la composición vive en el
  componente. Alternativa descartada: pasarle todo a `getNewTask` (acopla el
  modelo al `useTagStore` y al hook de nombres de columna).
- **Orden después de crear.** `sortListOfTasksInColumnsByPriority` corre sobre
  la lista ya con la tarea nueva: si tiene etiqueta de prioridad alta salta
  hacia arriba, si no queda al final. Sin esto, toda tarea nueva quedaría
  primera.
- **Guardas compartidas.** `isThisTaskListWithinTheLimit` es el mismo guard
  para crear y para mover (`moveThisTask`, `moveThisTaskToThisColumn`): subir
  el límite en un lugar lo sube para todos los flujos.
- **Límite conocido — validación optimista.** `updateTaskBoard` actualiza el
  cache antes de que responda el server (`onMutate`); si `saveTaskBoard` falla,
  `onError` revierte al snapshot previo. La validación real de negocio
  (descripción, límite) ya corrió en el cliente en `getNewTask` /
  `addTaskInFirstColumn`.
- **Código muerto.** `api/actions/createTask.ts` (y los otros CRUD granulares
  de `api/actions/`) no están cableados: el único camino de persistencia es
  `saveTaskBoard` full-sync. Candidatos a borrar.
- **2026-09-09 — C4 de código.** `docs/diagramas/crear-tarea-c4.{html,svg}`,
  dibujado a mano sobre el mismo patrón que `fecha-limite-c4.html` (la skill
  `diagram-design` no estaba disponible en la sesión).
- **Docs sincronizados:** `PRODUCT.md` (líneas de "Tareas" y "Menos es foco"),
  `docs/casos-de-uso.md` (`## Tareas`).
