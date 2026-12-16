import itertools
from typing import List, Tuple, Set, Dict, Optional

class ScrabbleNameBoard:
	def __init__(self, names: List[str]):
		self.names = [name.upper() for name in names]
		self.all_names_set = set(self.names)
		self.valid_boards = []

	def get_word_at_position(self, board: Dict[Tuple[int, int], str],
							row: int, col: int, direction: str) -> Optional[str]:
		"""Extract a word from the board at given position and direction."""
		word = []
		if direction == 'horizontal':
			# Find start of word
			start_col = col
			while (row, start_col - 1) in board:
				start_col -= 1
			# Build word
			curr_col = start_col
			while (row, curr_col) in board:
				word.append(board[(row, curr_col)])
				curr_col += 1
		else:  # vertical
			# Find start of word
			start_row = row
			while (start_row - 1, col) in board:
				start_row -= 1
			# Build word
			curr_row = start_row
			while (curr_row, col) in board:
				word.append(board[(curr_row, col)])
				curr_row += 1

		return ''.join(word) if word else None

	def check_all_words_valid(self, board: Dict[Tuple[int, int], str]) -> bool:
		"""Check if all words formed on the board are valid names."""
		checked_words = set()

		# Check all horizontal words
		positions = sorted(board.keys())
		for row, col in positions:
			# Check if this is the start of a horizontal word
			if (row, col - 1) not in board:  # Start of a word
				word = self.get_word_at_position(board, row, col, 'horizontal')
				if word and len(word) > 1 and word not in checked_words:
					checked_words.add(word)
					if word not in self.all_names_set:
						return False

		# Check all vertical words
		for row, col in positions:
			# Check if this is the start of a vertical word
			if (row - 1, col) not in board:  # Start of a word
				word = self.get_word_at_position(board, row, col, 'vertical')
				if word and len(word) > 1 and word not in checked_words:
					checked_words.add(word)
					if word not in self.all_names_set:
						return False

		return True

	def place_word(self, board: Dict[Tuple[int, int], str],
				   word: str, start_row: int, start_col: int,
				   direction: str) -> Optional[Dict[Tuple[int, int], str]]:
		"""Place a word on the board and check if all resulting words are valid."""
		new_board = board.copy()

		# First, check if we can place without conflicts
		for i, char in enumerate(word):
			if direction == 'horizontal':
				pos = (start_row, start_col + i)
			else:  # vertical
				pos = (start_row + i, start_col)

			if pos in new_board and new_board[pos] != char:
				return None  # Conflict

			new_board[pos] = char

		# Check if all words formed are valid
		if self.check_all_words_valid(new_board):
			return new_board
		return None

	def find_valid_placements(self, board: Dict[Tuple[int, int], str],
							word: str, placed_words: List[Dict]) -> List[Dict]:
		"""Find all valid placements for a word that create valid intersections."""
		valid_placements = []

		if not board:
			# First word - place horizontally at origin
			new_board = self.place_word({}, word, 0, 0, 'horizontal')
			if new_board:
				valid_placements.append({
					'board': new_board,
					'placement': {
						'word': word,
						'row': 0,
						'col': 0,
						'direction': 'horizontal'
					}
				})
			return valid_placements

		# Try to intersect with each placed word
		for placed in placed_words:
			placed_word = placed['word']

			# Find common letters
			for word_idx, char in enumerate(word):
				for placed_idx, placed_char in enumerate(placed_word):
					if char == placed_char:
						# Calculate position for new word
						if placed['direction'] == 'horizontal':
							# Place current word vertically
							new_row = placed['row'] - word_idx
							new_col = placed['col'] + placed_idx
							new_dir = 'vertical'
						else:
							# Place current word horizontally
							new_row = placed['row'] + placed_idx
							new_col = placed['col'] - word_idx
							new_dir = 'horizontal'

						# Try to place the word
						new_board = self.place_word(board, word, new_row, new_col, new_dir)
						if new_board:
							valid_placements.append({
								'board': new_board,
								'placement': {
									'word': word,
									'row': new_row,
									'col': new_col,
									'direction': new_dir
								}
							})

		return valid_placements

	def build_boards(self):
		"""Build all valid board configurations."""
		# Try different starting words
		for start_word in self.names:
			remaining = [w for w in self.names if w != start_word]
			initial_board = self.place_word({}, start_word, 0, 0, 'horizontal')
			initial_placement = [{
				'word': start_word,
				'row': 0,
				'col': 0,
				'direction': 'horizontal'
			}]
			self.recursive_build(initial_board, initial_placement, remaining)

	def recursive_build(self, board: Dict[Tuple[int, int], str],
					   placed_words: List[Dict], remaining_words: List[str]):
		"""Recursively build valid boards."""
		if not remaining_words:
			# All words placed successfully
			self.valid_boards.append({
				'board': board.copy(),
				'words': placed_words.copy()
			})
			return

		# Try each remaining word
		for i, word in enumerate(remaining_words):
			other_remaining = remaining_words[:i] + remaining_words[i+1:]

			# Find all valid placements for this word
			placements = self.find_valid_placements(board, word, placed_words)

			for placement_info in placements:
				new_board = placement_info['board']
				new_placed = placed_words + [placement_info['placement']]
				self.recursive_build(new_board, new_placed, other_remaining)

	def board_to_string(self, board_data: Dict) -> str:
		"""Convert a board to a printable grid-like string."""
		board = board_data['board']
		if not board:
			return ""

		# Find bounds
		min_row = min(pos[0] for pos in board)
		max_row = max(pos[0] for pos in board)
		min_col = min(pos[1] for pos in board)
		max_col = max(pos[1] for pos in board)

		# Build grid representation
		result = []

		# Top border
		result.append("+" + "-" * ((max_col - min_col + 1) * 2 + 1) + "+")

		for row in range(min_row, max_row + 1):
			line = ["| "]
			for col in range(min_col, max_col + 1):
				if (row, col) in board:
					line.append(board[(row, col)])
				else:
					line.append("·")
				line.append(" ")
			line.append("|")
			result.append(''.join(line))

		# Bottom border
		result.append("+" + "-" * ((max_col - min_col + 1) * 2 + 1) + "+")

		return '\n'.join(result)

	def count_intersections(self, board_data: Dict) -> int:
		"""Count the number of intersections in a board."""
		board = board_data['board']
		intersections = 0

		# Check each position
		for pos in board:
			row, col = pos
			# Check if this position is an intersection
			has_horizontal = ((row, col-1) in board or (row, col+1) in board)
			has_vertical = ((row-1, col) in board or (row+1, col) in board)

			if has_horizontal and has_vertical:
				intersections += 1

		return intersections

def main():
	# Input names
	names = ["Cliff", "Diane", "Collin", "Haley", "Cameron"]

	print(f"Finding Scrabble-style arrangements for: {', '.join(names)}")
	print("All intersections must form valid names from the list")
	print("=" * 60)

	generator = ScrabbleNameBoard(names)
	generator.build_boards()

	if not generator.valid_boards:
		print("\nNo valid arrangements found where all intersections form valid names!")
		print("This is because the names don't share enough letters in positions that")
		print("would allow them to intersect while maintaining valid name formations.")
		return

	# Sort boards by number of intersections
	boards_with_scores = []
	for board in generator.valid_boards:
		intersections = generator.count_intersections(board)
		boards_with_scores.append((intersections, board))

	boards_with_scores.sort(reverse=True, key=lambda x: x[0])

	# Remove duplicates
	unique_boards = []
	seen_patterns = set()

	for score, board in boards_with_scores:
		# Create a pattern that represents the board structure
		words_info = []
		for w in board['words']:
			words_info.append((w['word'], w['row'], w['col'], w['direction']))
		pattern = tuple(sorted(words_info , reverse=True))

		if pattern not in seen_patterns:
			seen_patterns.add(pattern)
			unique_boards.append((score, board))

	# Display results
	output_lines = []
	print(f"\nFound {len(unique_boards)} unique valid arrangements")
	print("\nArrangements (sorted by number of intersections):")
	print("=" * 60)
	output_lines.append(f"\nFound {len(unique_boards)} unique valid arrangements")
	output_lines.append("\nArrangements (sorted by number of intersections):")
	output_lines.append("=" * 60)

	# Show all valid arrangements
	for i, (intersections, board) in enumerate(unique_boards):
		arrangement_text = f"\nArrangement {i+1} - {intersections} intersections:"
		board_text = generator.board_to_string(board)

		print(arrangement_text)
		print(board_text)
		print()

		output_lines.append(arrangement_text)
		output_lines.append(board_text)
		output_lines.append("")


	# Save to file
	filename = "name_crossword_arrangements.txt"
	with open(filename, 'w') as f:
		f.write('\n'.join(output_lines))

	print(f"\nResults saved to '{filename}'")

	# For Google Colab - download the file
	try:
		from google.colab import files
		files.download(filename)
		print(f"File '{filename}' queued for download!")
	except ImportError:
		print("(Not running in Google Colab - file saved locally)")

if __name__ == "__main__":
	main()