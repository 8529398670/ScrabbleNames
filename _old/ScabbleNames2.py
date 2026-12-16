#!/usr/bin/env python3
"""
Scrabble-style interconnection generator
---------------------------------------

• Takes a list of words (case-insensitive).
• Builds the *best* connected board it can (maximising words placed).
• Real Scrabble rules enforced:
    – Words may run horizontally or vertically only.
    – They must intersect existing words on matching letters.
    – No side-touching: every orthogonal neighbour outside the
      crossing square must be blank.
• Prints the final board trimmed to its bounding box plus padding.
"""

from itertools import permutations

GRID_SIZE = 50          # generous blank canvas
PADDING   = 2           # whitespace around printed board
ADJ4      = [(-1,0), (1,0), (0,-1), (0,1)]   # orthogonal neighbours


# ─────────────────────────── helpers ────────────────────────────

def find_intersections(w1, w2):
    """Return (i,j) pairs where w1[i] == w2[j]."""
    return [(i, j) for i, c1 in enumerate(w1) for j, c2 in enumerate(w2) if c1 == c2]

def can_place(grid, word, r0, c0, horiz):
    """Check bounds, clashes, and *no side-touch* constraint."""
    dr, dc = (0, 1) if horiz else (1, 0)
    end_r  = r0 + dr * (len(word) - 1)
    end_c  = c0 + dc * (len(word) - 1)

    # 1) bounds
    if not (0 <= r0 < GRID_SIZE and 0 <= c0 < GRID_SIZE and
            0 <= end_r < GRID_SIZE and 0 <= end_c < GRID_SIZE):
        return False

    # 2) walk each letter
    for i, ch in enumerate(word):
        r, c = r0 + dr*i, c0 + dc*i
        cell  = grid[r][c]

        # clash
        if cell != ' ' and cell != ch:
            return False

        # side-touch (orthogonal only; skip along-the-word neighbours)
        for ar, ac in ADJ4:
            nr, nc = r + ar, c + ac
            if horiz and ar == 0:      # same row → neighbour lies on word axis
                continue
            if not horiz and ac == 0:  # same col → neighbour lies on word axis
                continue
            if 0 <= nr < GRID_SIZE and 0 <= nc < GRID_SIZE and grid[nr][nc] != ' ':
                return False

    # 3) squares before/after word must be blank
    br, bc = r0 - dr, c0 - dc          # before
    er, ec = end_r + dr, end_c + dc    # after
    if 0 <= br < GRID_SIZE and 0 <= bc < GRID_SIZE and grid[br][bc] != ' ':
        return False
    if 0 <= er < GRID_SIZE and 0 <= ec < GRID_SIZE and grid[er][ec] != ' ':
        return False

    return True

def place(grid, word, r0, c0, horiz):
    """Write word onto grid (assumes legality)."""
    dr, dc = (0, 1) if horiz else (1, 0)
    for i, ch in enumerate(word):
        grid[r0 + dr*i][c0 + dc*i] = ch

def bounding_box(grid):
    """Return min_row,max_row,min_col,max_col of non-blank cells, with padding."""
    rows = [i for i,row in enumerate(grid) if any(ch!=' ' for ch in row)]
    cols = [j for j in range(GRID_SIZE) if any(grid[i][j]!=' ' for i in range(GRID_SIZE))]
    if not rows or not cols:
        return 0, 0, 0, 0
    return (max(0, min(rows) - PADDING),
            min(GRID_SIZE-1, max(rows) + PADDING),
            max(0, min(cols) - PADDING),
            min(GRID_SIZE-1, max(cols) + PADDING))

def print_board(grid):
    r0, r1, c0, c1 = bounding_box(grid)
    print("=" * (c1 - c0 + 1))
    for r in range(r0, r1+1):
        line = ''.join(grid[r][c] if grid[r][c] != ' ' else '·'
                       for c in range(c0, c1+1))
        print(line.rstrip())
    print("=" * (c1 - c0 + 1))


# ─────────────────────── main search routine ────────────────────

def scrabble_board(words):
    """Find and print the best interconnected board for *words*."""
    words = [w.strip().upper() for w in words if w.strip()]
    if not words:
        return
    best_grid, best_placed = None, []

    for order in permutations(words):
        grid = [[' '] * GRID_SIZE for _ in range(GRID_SIZE)]
        placed = []

        # seed first word horizontally, centred
        r0 = GRID_SIZE // 2
        c0 = (GRID_SIZE - len(order[0])) // 2
        place(grid, order[0], r0, c0, horiz=True)
        placed.append((order[0], r0, c0, True))

        # try to place remaining words
        for word in order[1:]:
            done = False
            for w2, pr, pc, horiz2 in placed:
                for i, j in find_intersections(w2, word):
                    nr = pr + i if horiz2 else pr - j
                    nc = pc - j if horiz2 else pc + i
                    new_horiz = not horiz2
                    if can_place(grid, word, nr, nc, new_horiz):
                        place(grid, word, nr, nc, new_horiz)
                        placed.append((word, nr, nc, new_horiz))
                        done = True
                        break
                if done:
                    break

        # keep best
        if len(placed) > len(best_placed):
            best_grid, best_placed = grid, placed
            if len(best_placed) == len(words):     # perfect score — stop early
                break

    # ─── output ───
    print_board(best_grid)
    print(f"Placed {len(best_placed)}/{len(words)} words:")
    for w, r, c, horiz in best_placed:
        print(f"  • {w:<12} at ({r:02},{c:02})  {'H' if horiz else 'V'}")


# ───────────────────────────── demo ─────────────────────────────

if __name__ == "__main__":
    scrabble_board(["John", "Mark", "Mary", "Lucy"])
    print("\nAnother example:")
    scrabble_board(["ALICE", "BOB", "CHARLIE", "DIANA", "EDWARD"])
