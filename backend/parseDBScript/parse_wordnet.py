import nltk
import re
from nltk.corpus import wordnet as wn

# Ensure that NLTK's WordNet data is downloaded
nltk.download('wordnet')

def is_suitable_lemma(lemma):
    # Check if the lemma consists only of lowercase alphabetic characters (no numbers, underscores, punctuation, or uppercase letters)
    return re.match("^[a-z]+$", lemma.name())

# Open a file to write the filtered words
with open('filtered_generic_nouns_v3.txt', 'w') as output_file:
    seen = set()  # Keep track of lemmas already written to avoid duplicates
    # Iterate through all noun synsets
    for synset in list(wn.all_synsets(pos=wn.NOUN)):
        # For each synset, process each lemma
        for lemma in synset.lemmas():
            if is_suitable_lemma(lemma) and lemma.name() not in seen:
                # Write just the word, ensuring it's lowercase, alphabetic, and not a duplicate
                output_file.write(f"{lemma.name()}\n")
                seen.add(lemma.name())

print("Finished writing filtered generic nouns.")
