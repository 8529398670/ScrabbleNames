def find_intersections(word1, word2):
    """Find all possible intersection points between two words."""
    intersections = []
    for i, char1 in enumerate(word1.upper()):
        for j, char2 in enumerate(word2.upper()):
            if char1 == char2:
                intersections.append((i, j))
    return intersections

def get_word_at_position(grid, row, col, direction):
    """Get the word formed at a position in a given direction."""
    word = ""
    if direction == 'horizontal':
        # Go left to find start
        start_col = col
        while start_col > 0 and grid[row][start_col - 1] != ' ':
            start_col -= 1

        # Read the word from start to end
        current_col = start_col
        while current_col < len(grid[0]) and grid[row][current_col] != ' ':
            word += grid[row][current_col]
            current_col += 1

    else:  # vertical
        # Go up to find start
        start_row = row
        while start_row > 0 and grid[start_row - 1][col] != ' ':
            start_row -= 1

        # Read the word from start to end
        current_row = start_row
        while current_row < len(grid) and grid[current_row][col] != ' ':
            word += grid[current_row][col]
            current_row += 1

    return word

def check_all_words_valid(grid, valid_names):
    """Check that all words formed on the grid are in the valid names list."""
    valid_names_set = set(name.upper() for name in valid_names)

    # Check all horizontal words
    for row in range(len(grid)):
        col = 0
        while col < len(grid[0]):
            if grid[row][col] != ' ':
                # Found start of a word
                word = ""
                start_col = col
                while col < len(grid[0]) and grid[row][col] != ' ':
                    word += grid[row][col]
                    col += 1

                # Only check words longer than 1 character
                if len(word) > 1 and word not in valid_names_set:
                    return False, f"Invalid horizontal word '{word}' at row {row}, col {start_col}"
            else:
                col += 1

    # Check all vertical words
    for col in range(len(grid[0])):
        row = 0
        while row < len(grid):
            if grid[row][col] != ' ':
                # Found start of a word
                word = ""
                start_row = row
                while row < len(grid) and grid[row][col] != ' ':
                    word += grid[row][col]
                    row += 1

                # Only check words longer than 1 character
                if len(word) > 1 and word not in valid_names_set:
                    return False, f"Invalid vertical word '{word}' at row {start_row}, col {col}"
            else:
                row += 1

    return True, "All words valid"

def is_valid_placement(grid, word, row, col, direction, valid_names):
    """Check if a word can be placed at the given position without creating invalid words."""
    # Create a temporary grid to test the placement
    temp_grid = [row[:] for row in grid]  # Deep copy

    # Check bounds first
    if direction == 'horizontal':
        if col < 0 or col + len(word) >= len(grid[0]) or row < 0 or row >= len(grid):
            return False

        # Check for conflicts (must be empty or same letter)
        for i, char in enumerate(word):
            if temp_grid[row][col + i] != ' ' and temp_grid[row][col + i] != char:
                return False

        # Place the word temporarily
        for i, char in enumerate(word):
            temp_grid[row][col + i] = char

    else:  # vertical
        if row < 0 or row + len(word) >= len(grid) or col < 0 or col >= len(grid[0]):
            return False

        # Check for conflicts
        for i, char in enumerate(word):
            if temp_grid[row + i][col] != ' ' and temp_grid[row + i][col] != char:
                return False

        # Place the word temporarily
        for i, char in enumerate(word):
            temp_grid[row + i][col] = char

    # Now check if all words on the temporary grid are valid
    is_valid, error_msg = check_all_words_valid(temp_grid, valid_names)

    if not is_valid:
        return False

    return True

def place_word(grid, word, row, col, direction):
    """Place a word on the grid."""
    if direction == 'horizontal':
        for i, char in enumerate(word):
            grid[row][col + i] = char
    else:  # vertical
        for i, char in enumerate(word):
            grid[row + i][col] = char

def create_scrabble_board(names):
    """Create a scrabble-like interconnected board from a list of names."""
    if not names:
        return None, []

    # Convert names to uppercase for consistency
    names = [name.strip().upper() for name in names if name.strip()]

    if len(names) < 2:
        print("Need at least 2 names to create interconnections!")
        return None, []

    # Initialize grid with generous size
    grid_size = 50
    grid = [[' ' for _ in range(grid_size)] for _ in range(grid_size)]

    # Keep track of placed words and their positions
    placed_words = []

    # Place first word horizontally in the center
    start_row = grid_size // 2
    start_col = (grid_size - len(names[0])) // 2

    # Place first word
    for i, char in enumerate(names[0]):
        grid[start_row][start_col + i] = char

    placed_words.append({
        'word': names[0],
        'row': start_row,
        'col': start_col,
        'direction': 'horizontal',
        'positions': [(start_row, start_col + i) for i in range(len(names[0]))]
    })

    print(f"Placed '{names[0]}' horizontally at row {start_row}")

    # Try to place remaining words
    for word_idx, current_word in enumerate(names[1:], 1):
        placed = False
        print(f"\nTrying to place '{current_word}'...")

        # Try to intersect with each already placed word
        for placed_word in placed_words:
            if placed:
                break

            intersections = find_intersections(placed_word['word'], current_word)

            for intersection in intersections:
                placed_word_pos, current_word_pos = intersection

                # Calculate where the new word would be placed
                if placed_word['direction'] == 'horizontal':
                    # Place current word vertically
                    new_row = placed_word['row'] - current_word_pos
                    new_col = placed_word['col'] + placed_word_pos
                    new_direction = 'vertical'
                else:
                    # Place current word horizontally
                    new_row = placed_word['row'] + placed_word_pos
                    new_col = placed_word['col'] - current_word_pos
                    new_direction = 'horizontal'

                # Check if placement is valid (within bounds, no conflicts, and creates only valid words)
                if is_valid_placement(grid, current_word, new_row, new_col, new_direction, names):
                    # Place the word
                    place_word(grid, current_word, new_row, new_col, new_direction)

                    # Record the placement
                    if new_direction == 'horizontal':
                        positions = [(new_row, new_col + i) for i in range(len(current_word))]
                    else:
                        positions = [(new_row + i, new_col) for i in range(len(current_word))]

                    placed_words.append({
                        'word': current_word,
                        'row': new_row,
                        'col': new_col,
                        'direction': new_direction,
                        'positions': positions
                    })

                    print(f"  ✓ Placed '{current_word}' {new_direction}ly, intersecting with '{placed_word['word']}' at letter '{current_word[current_word_pos]}'")
                    placed = True
                    break

        if not placed:
            print(f"  ✗ Could not place '{current_word}' - no valid intersections found that follow Scrabble rules")

    return grid, placed_words

def print_board(grid):
    """Print the board, showing only the area with content."""
    # Find the bounds of the actual content
    min_row, max_row = len(grid), 0
    min_col, max_col = len(grid[0]), 0

    for i, row in enumerate(grid):
        for j, cell in enumerate(row):
            if cell != ' ':
                min_row = min(min_row, i)
                max_row = max(max_row, i)
                min_col = min(min_col, j)
                max_col = max(max_col, j)

    # Add some padding
    min_row = max(0, min_row - 2)
    max_row = min(len(grid) - 1, max_row + 2)
    min_col = max(0, min_col - 2)
    max_col = min(len(grid[0]) - 1, max_col + 2)

    print("\n" + "="*50)
    print("SCRABBLE INTERCONNECTION BOARD")
    print("="*50)

    # Print column numbers header
    print("   ", end="")
    for j in range(min_col, max_col + 1):
        print(f"{j%10}", end="")
    print()

    # Print the grid with row numbers
    for i in range(min_row, max_row + 1):
        print(f"{i:2d} ", end="")
        for j in range(min_col, max_col + 1):
            char = grid[i][j] if grid[i][j] != ' ' else '·'
            print(char, end="")
        print()

    print("="*50)

    # Print all words found on the board
    print("\nAll words formed on the board:")
    all_words = find_all_words_on_board(grid)
    for word_info in all_words:
        print(f"  • {word_info['word']} ({word_info['direction']}) at row {word_info['row']}, col {word_info['col']}")

def find_all_words_on_board(grid):
    """Find all words (length > 1) on the board."""
    words = []

    # Find horizontal words
    for row in range(len(grid)):
        col = 0
        while col < len(grid[0]):
            if grid[row][col] != ' ':
                word = ""
                start_col = col
                while col < len(grid[0]) and grid[row][col] != ' ':
                    word += grid[row][col]
                    col += 1

                if len(word) > 1:
                    words.append({
                        'word': word,
                        'direction': 'horizontal',
                        'row': row,
                        'col': start_col
                    })
            else:
                col += 1

    # Find vertical words
    for col in range(len(grid[0])):
        row = 0
        while row < len(grid):
            if grid[row][col] != ' ':
                word = ""
                start_row = row
                while row < len(grid) and grid[row][col] != ' ':
                    word += grid[row][col]
                    row += 1

                if len(word) > 1:
                    words.append({
                        'word': word,
                        'direction': 'vertical',
                        'row': start_row,
                        'col': col
                    })
            else:
                row += 1

    return words

def find_all_possible_boards(names_input, max_boards=10):
    """
    Find multiple possible board configurations by trying different approaches.
    """
    # Handle both string input and list input
    if isinstance(names_input, str):
        names = [name.strip() for name in names_input.split(',')]
    else:
        names = names_input

    names = [name.strip().upper() for name in names if name.strip()]

    if len(names) < 2:
        print("Need at least 2 names to create interconnections!")
        return []

    print(f"Finding multiple board configurations for: {', '.join(names)}")
    print("Using proper Scrabble rules (adjacent letters must form valid names)")
    print("-" * 70)

    all_boards = []

    # Strategy 1: Try different starting words
    for start_idx in range(len(names)):
        reordered_names = [names[start_idx]] + [n for i, n in enumerate(names) if i != start_idx]

        grid, placed_words = create_scrabble_board(reordered_names)

        if grid and placed_words:
            # Check if this is a unique configuration
            board_signature = create_board_signature(grid)
            is_unique = True
            for existing_board in all_boards:
                if existing_board['signature'] == board_signature:
                    is_unique = False
                    break

            if is_unique:
                all_boards.append({
                    'grid': grid,
                    'placed_words': placed_words,
                    'signature': board_signature,
                    'starting_word': reordered_names[0],
                    'words_placed': len(placed_words)
                })

                if len(all_boards) >= max_boards:
                    break

    # Strategy 2: Try different word orders
    import itertools

    # Try different permutations of names (limited to avoid too many)
    for perm in list(itertools.permutations(names))[:min(24, len(names) * 4)]:
        if len(all_boards) >= max_boards:
            break

        grid, placed_words = create_scrabble_board(list(perm))

        if grid and placed_words:
            board_signature = create_board_signature(grid)
            is_unique = True
            for existing_board in all_boards:
                if existing_board['signature'] == board_signature:
                    is_unique = False
                    break

            if is_unique:
                all_boards.append({
                    'grid': grid,
                    'placed_words': placed_words,
                    'signature': board_signature,
                    'starting_word': perm[0],
                    'words_placed': len(placed_words)
                })

    # Sort by number of words placed (best first)
    all_boards.sort(key=lambda x: x['words_placed'], reverse=True)

    return all_boards

def create_board_signature(grid):
    """Create a signature for a board to detect duplicates."""
    # Find all non-empty positions and their characters
    positions = []
    for i, row in enumerate(grid):
        for j, cell in enumerate(row):
            if cell != ' ':
                positions.append((i, j, cell))

    # Normalize by translating to origin
    if not positions:
        return ""

    min_row = min(pos[0] for pos in positions)
    min_col = min(pos[1] for pos in positions)

    normalized = [(r - min_row, c - min_col, char) for r, c, char in positions]
    normalized.sort()

    return str(normalized)

def scrabble_names(names_input, find_multiple=True, max_boards=5):
    """
    Main function to create scrabble interconnections from names.

    Args:
        names_input: Either a string of comma-separated names or a list of names
        find_multiple: Whether to find multiple board configurations
        max_boards: Maximum number of different boards to find
    """

    if find_multiple:
        boards = find_all_possible_boards(names_input, max_boards)

        if not boards:
            print("No valid interconnected boards found!")
            print("Remember: This follows Scrabble rules - adjacent letters must form valid names!")
            return []

        print(f"\n🎉 Found {len(boards)} different valid Scrabble board(s)! 🎉\n")

        for i, board in enumerate(boards, 1):
            print(f"\n{'='*70}")
            print(f"BOARD CONFIGURATION #{i}")
            print(f"Starting word: {board['starting_word']}")
            print(f"Words placed: {board['words_placed']}/{len(names_input.split(',') if isinstance(names_input, str) else names_input)}")
            print(f"{'='*70}")

            print_board(board['grid'])

        return boards

    else:
        # Handle both string input and list input
        if isinstance(names_input, str):
            names = [name.strip() for name in names_input.split(',')]
        else:
            names = names_input

        print(f"Creating Scrabble board with names: {', '.join(names)}")
        print("Using proper Scrabble rules (adjacent letters must form valid names)")
        print("-" * 70)

        grid, placed_words = create_scrabble_board(names)

        if grid:
            print_board(grid)

            print(f"\nSuccessfully placed {len(placed_words)} out of {len(names)} names:")
            for word_info in placed_words:
                print(f"  • {word_info['word']} ({word_info['direction']})")

        return [(grid, placed_words)] if grid else []

# Example usage
if __name__ == "__main__":
    # Test with the example names - find multiple boards
    test_names = "John, Mark, Mary, Lucy"
    scrabble_names(test_names, find_multiple=True, max_boards=5)

    print("\n" + "="*80)
    print("TRYING EXAMPLE WITH BETTER INTERSECTION POTENTIAL")
    print("="*80)

    # Example with names that should work better with Scrabble rules
    test_names2 = ["ANN", "ANNA", "DAN", "DANA"]
    scrabble_names(test_names2, find_multiple=True, max_boards=3)