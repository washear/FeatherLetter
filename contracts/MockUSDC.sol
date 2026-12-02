// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title MockUSDC — 仅供测试网的测试代币（6 位小数，公开铸造）
/// @notice 不是真 USDC。Base Sepolia 上亦有 Circle 官方测试 USDC，
///         第一版联调先用自建测试代币，部署记录中注明。
contract MockUSDC is ERC20 {
    constructor() ERC20("FeatherLetter Test USDC", "tUSDC") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    /// @notice 测试专用水龙头：任何人可铸给自己（仅测试网）
    function faucet(uint256 amount) external {
        _mint(msg.sender, amount);
    }

    function mintTo(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
