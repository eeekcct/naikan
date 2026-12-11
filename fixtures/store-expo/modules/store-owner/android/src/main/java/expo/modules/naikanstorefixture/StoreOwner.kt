package expo.modules.naikanstorefixture

private const val ACCOUNT = 11
private const val REPO = 21
private const val VALUE = 73
private const val MAX_ID = 65535

// One renderer-owned slot and one fixed data cell. No I/O, keys, tokens or caller payloads.
internal class StoreOwner {
  private data class Stage(val ticket: Int, val save: Boolean)
  private data class Scope(val account: Int, val repo: Int, val generation: Int)
  private var stage: Stage? = null
  private var generation = 0
  private var lastTicket = 0
  private var active: Scope? = null
  private var record: Int? = null
  private var journal: Scope? = null
  private var failedClear: Scope? = null
  private var destroyed = false

  @Synchronized
  fun command(op: Double, account: Double, repo: Double, epoch: Double, ticket: Double): IntArray {
    if (destroyed || account != ACCOUNT.toDouble() || repo != REPO.toDouble() ||
      !boundedInteger(epoch) || !boundedInteger(ticket)
    ) return denied()
    val scope = Scope(ACCOUNT, REPO, epoch.toInt())
    val id = ticket.toInt()
    if (op != 4.0 && id != 0) return denied()
    if (op == 1.0) {
      if (scope.generation != 0 || active != null || journal != null || failedClear != null || generation >= MAX_ID) return denied()
      val granted = scope.copy(generation = ++generation)
      active = granted
      return reply(1, granted)
    }
    if (op == 7.0) {
      // Reach the retained scope directly. Ordinary journal reads refuse this state.
      if (failedClear != scope || journal != null) return denied()
      journal = scope
      if (!purgeAndVerify(scope)) return denied()
      journal = null // the synthetic retry acknowledgement succeeded
      failedClear = null
      return reply(8, scope)
    }
    if (active != scope || journal != null || failedClear != null) return denied()
    return when (op) {
      2.0, 3.0 -> {
        if (stage != null || lastTicket >= MAX_ID) return denied()
        val staged = Stage(++lastTicket, save = op == 3.0)
        stage = staged
        reply(2, scope, staged.ticket)
      }
      4.0 -> {
        val staged = stage?.takeIf { it.ticket == id } ?: return denied()
        // The active scope check and native handoff/mutation share this same monitor.
        stage = null
        if (staged.save) {
          record = VALUE
          reply(4, scope, id)
        } else {
          val data = record
          if (data == null) reply(5, scope, id) else reply(3, scope, id, data)
        }
      }
      5.0 -> {
        lock()
        reply(6, scope)
      }
      6.0 -> {
        lock()
        journal = scope
        if (!purgeAndVerify(scope)) return denied()
        journal = null // model unlink followed by failed acknowledgement; not durable I/O
        failedClear = scope
        reply(7, scope)
      }
      else -> denied()
    }
  }

  @Synchronized
  fun lock() {
    active = null
    stage = null
  }

  @Synchronized
  fun destroy() {
    lock()
    record = null
    journal = null
    failedClear = null
    destroyed = true
  }

  // Used only by the host probe, not registered in the Expo API.
  @Synchronized
  fun ordinaryJournalReadable() = !destroyed && failedClear == null

  private fun purgeAndVerify(scope: Scope): Boolean {
    if (journal != scope) return false
    eraseFixedRecord()
    return fixedRecordAbsent()
  }

  private fun eraseFixedRecord() { record = null }
  private fun fixedRecordAbsent() = record == null

  private fun boundedInteger(value: Double) = value >= 0.0 && value <= MAX_ID && value == value.toInt().toDouble()

  private fun reply(status: Int, scope: Scope, ticket: Int = 0, data: Int = 0) =
    intArrayOf(status, scope.account, scope.repo, scope.generation, ticket, data)
}

internal fun denied() = IntArray(6)
