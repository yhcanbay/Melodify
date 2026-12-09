package com.yhcanbay.melodify.playback

object QueueRules {
    data class Move(val from: Int, val to: Int)

    fun physicalOrder(ids: List<String>, repeat: String): List<String> =
        if (repeat == "once") ids.flatMap { listOf(it, it) } else ids.toList()

    fun logicalIndex(physical: Int, repeat: String): Int = if (repeat == "once") physical / 2 else physical

    fun physicalIndex(logical: Int, repeat: String, pass: Int = 0): Int =
        if (repeat == "once") logical * 2 + pass.coerceIn(0, 1) else logical

    fun manualNext(current: Int, count: Int): Int = if (count == 0) 0 else (current + 1).mod(count)

    fun manualPrevious(current: Int, count: Int, positionMs: Long): Int = when {
        count == 0 -> 0
        positionMs > 3000 -> current
        else -> (current - 1).mod(count)
    }

    fun validateOrder(current: List<String>, requested: List<String>) {
        val requestedIds = requested.toSet()
        require(requested.size == requestedIds.size && requested.size == current.size && requestedIds == current.toSet()) {
            "Sıralama mevcut kuyruğun tüm parçalarını tam bir kez içermeli."
        }
    }

    fun reorderMoves(current: List<String>, requested: List<String>): List<Move> {
        validateOrder(current, requested)
        val first = current.indices.firstOrNull { current[it] != requested[it] } ?: return emptyList()
        val last = current.indices.last { current[it] != requested[it] }
        if (requested[first] == current[last] && (first + 1..last).all { requested[it] == current[it - 1] }) {
            return listOf(Move(last, first))
        }
        if (requested[last] == current[first] && (first until last).all { requested[it] == current[it + 1] }) {
            return listOf(Move(first, last))
        }

        val reordered = current.toMutableList()
        return buildList {
            for (to in first..last) {
                if (reordered[to] == requested[to]) continue
                val from = reordered.indexOf(requested[to])
                reordered.add(to, reordered.removeAt(from))
                add(Move(from, to))
            }
        }
    }
}
