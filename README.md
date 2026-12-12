# The Riemann Hypothesis, Visualized

An interactive, step-by-step explanation of the Riemann Hypothesis, built with D3.js for CMSC471.


## Description

The Riemann Hypothesis has been open since 1859 and is often called the hardest problem in mathematics. At its heart is a simple question: is there a pattern to the prime numbers?

This project walks a reader with no number-theory background from "what is a prime?" to why the zeros of the zeta function matter, using six linked interactive views:

1. **Ulam spiral.** Numbers written in a square spiral with the primes highlighted, up to 1,000,000.
2. **Prime-counting staircase.** The true count of primes π(x) against Gauss's smooth estimate Li(x).
3. **The error.** The gap between the two, shown inside the bound the Riemann Hypothesis promises.
4. **The zeta function.** The zeros on the complex plane, next to the value of ζ along the critical line.
5. **Building the staircase from waves.** A slider adds one wave per zeta zero (up to 300) until the smooth curve turns into the weighted prime staircase.
6. **Why the line at ½ matters.** A slider moves a hypothetical zero off the line to show how much larger the error would become.


## Data

- **Primes:** the [Prime Pages first-million prime list](https://t5k.org/lists/small/millions/), trimmed to the 664,579 primes at or below 10,000,000 (`primes.js`).
- **Zeta zeros:** the first 300 zero heights, computed with mpmath (`zeros.js`).
- **Zeta values:** 1,601 samples of Z(t) from t = 0 to 80, computed with mpmath (`zcurve.js`).

Full source and transformation notes are in the "Data and sources" section at the bottom of the page.

## Team

Canvas Group 2: Matthew, Jonathan, and Joshua.
