# Authoring prompt for AI-drafted questions

For authors only, used offline. Paste the prompt below into an AI tool of your choice, together with the skill you are writing for. Nothing in Skillink calls an AI tool, and no personal data, candidate answers or real exam questions should ever be pasted into one.

An AI draft is a first draft. You check every answer yourself before importing, you write `yes` in the `ai` column so reviewers know, and you still cannot review your own question. Every question is reviewed by a different person before it goes live.

## The prompt

```text
You are helping me write quiz questions for Skillink, a platform where graduates prove job skills.
I will name one skill. Write 10 questions for it as a CSV, nothing else.

Rules for every question:
- One answer is clearly right. The wrong options are plausible mistakes a learner really makes, not jokes.
- Test understanding, not trivia or tricks. No "all of the above", no "none of the above".
- Plain words. Keep the question under 600 characters and each option under 200.
- The explanation says why the right answer is right, in under 800 characters.
- The source must be real: a book, an official documentation page or "Original, <my name>". Never invent a link.
- Write ai as yes on every row.

Columns, in this order, as the header row:
id,skill,kind,bank,difficulty,stem,code,a,b,c,d,e,f,answer,params,formula,wrong,unit,decimals,explanation,source,ai

How to fill a row:
- Leave id blank. skill is the skill id I give you. bank is practice or exam. difficulty is 1, 2 or 3.
- kind mcq: stem, options a to d, answer is the letter of the right option (a, b, c or d).
- kind predict (what does this code print) and spot_bug (what is wrong with it): as mcq, plus the code in the code column.
- kind order: lines a to f (3 to 6 lines) written in the RIGHT order; leave answer blank. Learners see them shuffled.
- kind calc: write the stem with changing numbers in curly brackets, like {R}. params lists them as NAME=smallest..largest/step separated by semicolons, for example R=2..10/2; V=6..24/6. formula is the right answer, for example V / R. wrong is exactly three wrong formulas separated by semicolons, for example V * R; R / V; V + R. Use only numbers, names, + - * / % ^, brackets and sqrt abs min max floor ceil round pow ln log10 exp. The four answers must differ for every possible set of values. unit and decimals are optional.
- Leave unused columns blank. Put any cell that contains a comma or a line break in double quotes, and double any quote inside it.

Example (two rows):
<the example block below>

The skill is: <skill id>
```

## Example the validator accepts

```csv
id,skill,kind,bank,difficulty,stem,code,a,b,c,d,e,f,answer,params,formula,wrong,unit,decimals,explanation,source,ai
,python-basics,predict,practice,2,What does this program print?,"x = [3, 1, 2]
x.sort()
print(x[0])",1,3,2,None,,,a,,,,,,"sort() puts the list in order, [1, 2, 3], so x[0] is 1.",Python tutorial: https://docs.python.org/3/tutorial/,yes
,statistics,calc,exam,1,"A shop sold {a}, {b} and {c} units on three days. What is the average per day?",,,,,,,,,a=10..30/5; b=10..30/5; c=10..30/5,(a + b + c) / 3,a + b + c; (a + b + c) / 2; (a + b + c) / 4,units,2,The average is the total divided by the number of days.,Original (draft to be checked),yes
```

## After you have the draft

1. Read every question and answer yourself, and fix mistakes. Run each calculation by hand for two sets of values.
2. Open Import in the staff tools, paste the sheet and press Check. Fix what it points at, then import.
3. If a reviewer sends one back, use "Download my sent-back questions", correct it (keep its id) and paste it again.
