// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {PayPerCallGateway} from "../src/PayPerCallGateway.sol";

contract MockTUSD8 is ERC20 {
    constructor() ERC20("Test USD8", "tUSD8") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

contract PayPerCallGatewayTest is Test {
    event CallPaid(
        bytes32 indexed requestId,
        uint256 indexed endpointId,
        address indexed payer,
        address executor,
        uint256 amount,
        bool isAgent
    );
    event EscrowReleased(bytes32 indexed requestId, address indexed provider, uint256 amount);
    event EscrowRefunded(bytes32 indexed requestId, address indexed payer, uint256 amount);

    MockTUSD8 public tusd8;
    PayPerCallGateway public gateway;

    address public provider = makeAddr("provider");
    address public human = makeAddr("human");
    address public agent = makeAddr("agent");

    uint256 public constant PRICE_PER_CALL = 50_000; // 0.05 tUSD8 (6 decimals)
    uint256 public endpointId;

    function setUp() public {
        tusd8 = new MockTUSD8();
        gateway = new PayPerCallGateway(address(tusd8));

        // Mint initial balance to human (10 tUSD8 = 10_000_000)
        tusd8.mint(human, 10_000_000);

        // Provider registers default endpoint (0.05 tUSD8)
        vm.prank(provider);
        endpointId = gateway.registerEndpoint(PRICE_PER_CALL, "https://api.aevum.io/v1/inference");
    }

    function test_MockTUSD8_Decimals() public view {
        assertEq(tusd8.decimals(), 6);
    }

    function test_PayDirect_Human() public {
        bytes32 requestId = keccak256("req-direct-1");
        uint256 providerBalanceBefore = tusd8.balanceOf(provider);
        uint256 humanBalanceBefore = tusd8.balanceOf(human);

        vm.startPrank(human);
        tusd8.approve(address(gateway), PRICE_PER_CALL);

        vm.expectEmit(true, true, true, true);
        emit CallPaid(requestId, endpointId, human, human, PRICE_PER_CALL, false);

        gateway.payDirect(requestId, endpointId);
        vm.stopPrank();

        assertEq(tusd8.balanceOf(provider), providerBalanceBefore + PRICE_PER_CALL);
        assertEq(tusd8.balanceOf(human), humanBalanceBefore - PRICE_PER_CALL);
        assertTrue(gateway.processedRequests(requestId));
    }

    function test_Idempotency_AntiReplay() public {
        bytes32 requestId1 = keccak256("req-replay-direct");

        vm.startPrank(human);
        tusd8.approve(address(gateway), 1_000_000);
        gateway.payDirect(requestId1, endpointId);

        // Second call with the same requestId via payDirect must revert
        vm.expectRevert(PayPerCallGateway.RequestAlreadyProcessed.selector);
        gateway.payDirect(requestId1, endpointId);

        // Grant session to agent to also test anti-replay on payViaAgentSession
        gateway.grantAgentSession(agent, 500_000, 100_000, 1 hours);
        vm.stopPrank();

        bytes32 requestId2 = keccak256("req-replay-agent");
        vm.startPrank(agent);
        gateway.payViaAgentSession(requestId2, endpointId, human);

        // Second call with the same requestId via payViaAgentSession must revert
        vm.expectRevert(PayPerCallGateway.RequestAlreadyProcessed.selector);
        gateway.payViaAgentSession(requestId2, endpointId, human);
        vm.stopPrank();
    }

    function test_AgentSession_SuccessAndGuardrails() public {
        uint256 budgetCap = 500_000; // 0.5 tUSD8
        uint256 maxPerCall = 100_000; // 0.1 tUSD8
        uint256 duration = 1 hours;

        // Provider also registers an expensive endpoint (0.15 tUSD8 > maxPerCall)
        vm.prank(provider);
        uint256 expensiveEndpointId = gateway.registerEndpoint(150_000, "https://api.aevum.io/v1/heavy-model");

        // Provider registers a 0.1 tUSD8 endpoint (== maxPerCall)
        vm.prank(provider);
        uint256 maxAllowedEndpointId = gateway.registerEndpoint(100_000, "https://api.aevum.io/v1/medium-model");

        // Human approves gateway and grants agent session
        vm.startPrank(human);
        tusd8.approve(address(gateway), 2_000_000);
        gateway.grantAgentSession(agent, budgetCap, maxPerCall, duration);
        vm.stopPrank();

        assertEq(gateway.getRemainingSessionBudget(human, agent), budgetCap);

        // 1. Agent successfully pays via session (50_000)
        vm.startPrank(agent);
        bytes32 req1 = keccak256("agent-req-1");
        vm.expectEmit(true, true, true, true);
        emit CallPaid(req1, endpointId, human, agent, PRICE_PER_CALL, true);
        gateway.payViaAgentSession(req1, endpointId, human);

        assertEq(gateway.getRemainingSessionBudget(human, agent), budgetCap - PRICE_PER_CALL); // 450_000 left
        assertEq(tusd8.balanceOf(provider), PRICE_PER_CALL);

        // 2. ExceedsMaxPerCall guardrail: calling endpoint costing 150_000 (> 100_000 maxPerCall) reverts
        vm.expectRevert(PayPerCallGateway.ExceedsMaxPerCall.selector);
        gateway.payViaAgentSession(keccak256("agent-req-expensive"), expensiveEndpointId, human);

        // 3. Spend up to 450_000 total (4 more calls of 100_000 each -> spent = 450_000, remaining = 50_000)
        gateway.payViaAgentSession(keccak256("agent-req-2"), maxAllowedEndpointId, human);
        gateway.payViaAgentSession(keccak256("agent-req-3"), maxAllowedEndpointId, human);
        gateway.payViaAgentSession(keccak256("agent-req-4"), maxAllowedEndpointId, human);
        gateway.payViaAgentSession(keccak256("agent-req-5"), maxAllowedEndpointId, human);

        assertEq(gateway.getRemainingSessionBudget(human, agent), 50_000);

        // 4. ExceedsSessionBudget guardrail: trying to spend 100_000 when only 50_000 remains in budgetCap
        vm.expectRevert(PayPerCallGateway.ExceedsSessionBudget.selector);
        gateway.payViaAgentSession(keccak256("agent-req-over-budget"), maxAllowedEndpointId, human);
        vm.stopPrank();

        // 5. Revoke session guardrail: human revokes session, agent can no longer spend the remaining 50_000
        vm.prank(human);
        gateway.revokeAgentSession(agent);

        assertEq(gateway.getRemainingSessionBudget(human, agent), 0);

        vm.prank(agent);
        vm.expectRevert(PayPerCallGateway.SessionNotActive.selector);
        gateway.payViaAgentSession(keccak256("agent-req-after-revoke"), endpointId, human);
    }

    function test_AtomicEscrow_ReleaseAndRefund() public {
        vm.startPrank(human);
        tusd8.approve(address(gateway), 1_000_000);
        gateway.grantAgentSession(agent, 500_000, 100_000, 1 hours);
        vm.stopPrank();

        // --- Part 1: Lock Escrow & Release to Provider ---
        bytes32 reqRelease = keccak256("escrow-req-release");
        uint256 providerBefore = tusd8.balanceOf(provider);
        uint256 humanBefore = tusd8.balanceOf(human);

        vm.prank(agent);
        gateway.lockEscrowViaAgent(reqRelease, endpointId, human);

        // Funds are locked in gateway contract
        assertEq(tusd8.balanceOf(address(gateway)), PRICE_PER_CALL);
        assertEq(tusd8.balanceOf(human), humanBefore - PRICE_PER_CALL);

        // Agent releases escrow after API response is verified
        vm.prank(agent);
        vm.expectEmit(true, true, false, true);
        emit EscrowReleased(reqRelease, provider, PRICE_PER_CALL);
        gateway.releaseEscrow(reqRelease);

        assertEq(tusd8.balanceOf(address(gateway)), 0);
        assertEq(tusd8.balanceOf(provider), providerBefore + PRICE_PER_CALL);

        // --- Part 2: Lock Escrow & Refund after 15-minute Timeout ---
        bytes32 reqRefund = keccak256("escrow-req-refund");
        uint256 humanBeforeSecondLock = tusd8.balanceOf(human);

        vm.prank(agent);
        gateway.lockEscrowViaAgent(reqRefund, endpointId, human);

        assertEq(tusd8.balanceOf(address(gateway)), PRICE_PER_CALL);
        assertEq(tusd8.balanceOf(human), humanBeforeSecondLock - PRICE_PER_CALL);

        // Attempting refund before 15 minutes must revert
        vm.prank(human);
        vm.expectRevert(PayPerCallGateway.EscrowNotExpiredYet.selector);
        gateway.refundEscrow(reqRefund);

        // Advance time past 15 minutes
        vm.warp(block.timestamp + 15 minutes + 1);

        // Payer (human) refunds the expired escrow
        vm.prank(human);
        vm.expectEmit(true, true, false, true);
        emit EscrowRefunded(reqRefund, human, PRICE_PER_CALL);
        gateway.refundEscrow(reqRefund);

        assertEq(tusd8.balanceOf(address(gateway)), 0);
        assertEq(tusd8.balanceOf(human), humanBeforeSecondLock);
    }
}
