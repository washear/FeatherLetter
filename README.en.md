# FeatherLetter

Decentralized mail: you pay to send, they are paid to read. Bring the letter to Garcia.

[中文](README.md) | English

## Purpose

Pay to reach the person you want to reach — someone whose contact details you don't have — and make sure they read your letter.

## Decentralized

FeatherLetter needs no server. Nobody runs it, nobody manages it, there is no censorship — you are responsible for what you write. The protocol runs by itself: email delivers, the blockchain registers claims, settles payments and releases funds after reading.

Filtering and blocking tools are provided in the app; what you filter is your own choice. Senders are verified identities with on-chain records, and bear responsibility for what they send.

## Features

- **Paid letters, guaranteed read**: the money travels with the letter and is locked in a smart contract. The recipient reads first, then decides to take the money or donate it.
- **Reach anyone**: you don't need their email address. Write to any identifier you know — a name plus organization, a social media address — and the letter waits on the public claim list until they claim it.
- **Replies are free**: once a conversation starts, continuing on the same topic costs nothing. Only a brand-new letter is paid.
- **Two-party privacy**: correspondence between the two parties is encrypted; nobody else can read it.
- **Open letters**: you can also write a public letter that anyone can read; the recipient is still paid for reading it.
- **Targeted delivery**: send by industry, region and other attributes — still one letter, one recipient, paid per letter.
- **Ads that prove they were read**: with ad letters, the recipient is paid after reading — payment is proof the ad was actually seen.

## Price

- **Letter payment**: from 1 USDC, paid in full to the recipient.
- **Commission**: a fixed 1%, paid by the sender on top, to FeatherLetter.
- **Network fee**: the Base network fee, floating — about 0.01 to 0.5 USDC per letter, typically around 0.02 USDC. Paid to the Base network, not to FeatherLetter. Prepaid by the sender; any unused part is refunded.

## How to use

**Requirement**: your own wallet (MetaMask). You keep your private keys yourself; FeatherLetter never touches them.

Three steps:

1. **Top up**: buy USDC on an exchange and put it in your wallet.
2. **Send**: write your letter, enter any identifier you know for the recipient and the amount, confirm payment. The money is locked in the contract; the letter is delivered — or, if the recipient hasn't claimed their identity yet, stored encrypted and listed on the public claim list.
3. **Notify**: post on your own social media naming the recipient, with the claim link, telling them a letter is waiting.

**Receiving**: see the notice, or find your letter on the claim list → claim it → read → take the money or donate it. Receiving costs nothing; the sender prepaid the fees.

## Project structure

- **Where the web app lives**: the canonical copy lives on IPFS; the code is open source on GitHub and anyone can host a copy. A domain name is only an entrance.
- **Where identities and records live**: FeatherLetter numbers, claim registrations and the status of every letter are recorded in a smart contract on the Base blockchain — public and verifiable.
- **Where letter content lives**: the text is encrypted and stored on IPFS; only a hash goes on chain. Only the two parties can decrypt and read it. Unclaimed letters are stored the same way and shown on the public claim list — the list shows only the identifier, the count and the amount, never the content.
- **Where the money lives**: in exactly two places — your own wallet, and the smart contract. Sending locks the money in the contract; after reading, it is released by the rules. The platform has no collection account and never handles money. On release, the contract automatically sends the commission to the commission address (a multisig wallet).
- **Where your wallet lives**: your MetaMask wallet lives on your own device, and your private keys stay with you. FeatherLetter has no server storing wallets and cannot touch anyone's keys.

## Status

Design finalized, under development. Version 1 is web only.
