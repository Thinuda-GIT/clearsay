# clearsay

For people whose speech is hard to understand. Teach it your own phrases, say them your way, and your phone says them clearly.

**[Open it on your phone](https://thinuda-git.github.io/clearsay/)**

![Three phone screens: listening, speaking a phrase in large letters, and asking which phrase was meant](screenshot.png)

After a stroke, or with Parkinson's or cerebral palsy, many people know exactly what they want to say, but strangers do not understand them. Phone assistants do not understand them either, because they learned from other voices.

clearsay learns from yours:

1. Write a phrase, such as "Can I have some water?"
2. Say it your way, three times. The whole phrase, one word or any sound works, as long as you can make it again.
3. From then on, say it and your phone speaks it. It also shows the phrase in very large letters.

## What it does

- **Works in any language**, because it compares sounds and knows no words. If your device has no voice for your language, a family member can record a clear one.
- **Asks when it is not sure.** You get up to four large buttons, and it remembers your answer.
- **Waits for you.** You choose how long a pause may be.
- **Works by tapping too**, on days when speaking is hard.
- **Easy to hit.** Buttons are large, stay in place and ignore a second tap from a shaky hand.
- **Works without the internet** after the first visit, and can be added to the home screen.
- **Private.** Your recordings stay on your device. There is no account and no server.

## How often is it right?

I tested it with real recordings of three people it was not tuned with, who say the numbers 0 to 9. Single short words are the hardest case. It got three examples of each word.

| | Quiet room | Noisy room |
|---|---|---|
| Says the right phrase at once | 82.8% | 54.5% |
| Asks, with the right one among the choices | 17.0% | 43.0% |
| Does not recognise it | 0.1% | 2.4% |
| Says a wrong phrase | 0.2% | 0.1% |

With six examples of each word, it is right at once in 87.6% of the tries in a quiet room. When someone says a word it was never taught, it speaks by mistake in about 1 of 10 tries. If that is a problem, choose "Always ask before it speaks" in the settings.

I also tried 100 whole sentences from two computer voices, at very different speeds and pitches. It never said a wrong one, but it asked in 46 of them.

**These people speak clearly.** I had no recordings of people with a speech impairment, so I do not know yet how well it works for them. It should work best for people who say a phrase in a similar way each time. If you try it, please [tell me how it went](https://github.com/Thinuda-GIT/clearsay/issues).

## Please note

- It is not a medical device. Do not depend on it in an emergency.
- It knows only the phrases you teach it. It does not turn free speech into text.
- It cannot tell your voice from other voices. In a noisy room, hold the phone close.
- Your phrases are only on your device. Save a copy in the settings.
- I tested it in Chromium, the engine of Chrome and Edge. I have not tested it on an iPhone or in Firefox.

Other tools may suit you better. [Voiceitt](https://www.voiceitt.com/) understands free speech, for a monthly fee. [Allophone](https://github.com/nukerobber/allophone) uses a similar idea to control a Windows computer.

## How it works

It turns each recording into a row of numbers that describe the sound every 15 milliseconds (MFCC). Then it stretches and squeezes your new recording to fit the old ones (dynamic time warping) and measures what is left. It speaks only if one phrase is clearly closer than all others.

## Work on it

Open `index.html` in a browser. There is nothing to install or build. The recognition is in `core.js`.

```
node --test
```

To repeat the test above, download the [Free Spoken Digit Dataset](https://github.com/Jakobovits/free-spoken-digit-dataset) and run:

```
node evaluate.js free-spoken-digit-dataset/recordings
```

## License

[MIT](LICENSE)
