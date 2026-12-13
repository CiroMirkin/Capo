import { describe, it, expect, vi, beforeEach } from 'vitest'
import { saveTaskBoard } from './saveTaskBoard'
import { prisma } from '@/shared/lib/prisma'
import { emptyTaskBoard } from '@/features/tasks/model/taskBoard'

vi.mock('@/shared/lib/serverAuth', () => ({
	requireBoardAccess: vi.fn().mockResolvedValue(undefined),
}))

const tx = {
	column: {
		findFirst: vi.fn().mockResolvedValue(null),
		count: vi.fn(),
		update: vi.fn().mockResolvedValue(undefined),
		create: vi.fn().mockResolvedValue({ id: 'new-col' }),
		upsert: vi.fn().mockResolvedValue(undefined),
		deleteMany: vi.fn().mockResolvedValue(undefined),
	},
	task: {
		findFirst: vi.fn().mockResolvedValue(null),
		deleteMany: vi.fn().mockResolvedValue(undefined),
		upsert: vi.fn().mockResolvedValue(undefined),
	},
}

vi.mock('@/shared/lib/prisma', () => ({
	prisma: { $transaction: vi.fn() },
}))

describe('saveTaskBoard (server action)', () => {
	beforeEach(() => {
		vi.clearAllMocks()
		vi.mocked(prisma.$transaction).mockImplementation(((
			fn: (t: typeof tx) => Promise<unknown>
		) => fn(tx)) as never)
		tx.column.findFirst.mockResolvedValue(null)
		tx.task.findFirst.mockResolvedValue(null)
	})

	it('rechaza el tablero por defecto si el tablero ya tiene columnas reales, sin borrar columnas ni tareas', async () => {
		tx.column.count.mockResolvedValue(4)

		await expect(saveTaskBoard({ boardId: 'b1', taskBoard: emptyTaskBoard })).rejects.toThrow()

		expect(tx.column.deleteMany).not.toHaveBeenCalled()
		expect(tx.task.deleteMany).not.toHaveBeenCalled()
		expect(tx.column.update).not.toHaveBeenCalled()
	})

	it('crea las columnas por defecto en un tablero que todavía no tiene ninguna', async () => {
		tx.column.count.mockResolvedValue(0)

		await saveTaskBoard({ boardId: 'b1', taskBoard: emptyTaskBoard })

		expect(tx.column.create).toHaveBeenCalledTimes(3)
	})
})
