// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

contract PayPerCallGateway is ReentrancyGuard {
    using SafeERC20 for IERC20;

    IERC20 public immutable tUSD8;

    struct Endpoint {
        address provider;
        uint256 pricePerCall;
        bool active;
        string metadataURI;
    }

    struct AgentSession {
        address owner;
        uint256 budgetCap;
        uint256 spent;
        uint256 maxPerCall;
        uint256 expiresAt;
        bool active;
    }

    struct EscrowPayment {
        address payer;
        address provider;
        uint256 endpointId;
        uint256 amount;
        uint256 deadline;
        bool settled;
    }

    uint256 public nextEndpointId = 1;
    uint256 public constant ESCROW_TIMEOUT = 15 minutes;

    mapping(uint256 => Endpoint) public endpoints;
    mapping(address => mapping(address => AgentSession)) public agentSessions;
    mapping(bytes32 => bool) public processedRequests;
    mapping(bytes32 => EscrowPayment) public escrows;

    event EndpointRegistered(uint256 indexed endpointId, address indexed provider, uint256 pricePerCall, string metadataURI);
    event EndpointUpdated(uint256 indexed endpointId, uint256 newPrice, bool active);
    event AgentSessionGranted(address indexed owner, address indexed agent, uint256 budgetCap, uint256 maxPerCall, uint256 expiresAt);
    event AgentSessionRevoked(address indexed owner, address indexed agent);
    event CallPaid(bytes32 indexed requestId, uint256 indexed endpointId, address indexed payer, address executor, uint256 amount, bool isAgent);
    event EscrowLocked(bytes32 indexed requestId, uint256 indexed endpointId, address indexed payer, uint256 amount, uint256 deadline);
    event EscrowReleased(bytes32 indexed requestId, address indexed provider, uint256 amount);
    event EscrowRefunded(bytes32 indexed requestId, address indexed payer, uint256 amount);

    error InvalidAddress();
    error InvalidAmount();
    error EndpointNotActive();
    error NotEndpointProvider();
    error RequestAlreadyProcessed();
    error SessionNotActive();
    error SessionExpired();
    error ExceedsMaxPerCall();
    error ExceedsSessionBudget();
    error EscrowNotFound();
    error EscrowAlreadySettled();
    error NotEscrowPayer();
    error EscrowNotExpiredYet();

    constructor(address _tUSD8) {
        if (_tUSD8 == address(0)) revert InvalidAddress();
        tUSD8 = IERC20(_tUSD8);
    }

    function registerEndpoint(uint256 pricePerCall, string calldata metadataURI) external returns (uint256 endpointId) {
        if (pricePerCall == 0) revert InvalidAmount();
        endpointId = nextEndpointId++;
        endpoints[endpointId] = Endpoint({
            provider: msg.sender,
            pricePerCall: pricePerCall,
            active: true,
            metadataURI: metadataURI
        });
        emit EndpointRegistered(endpointId, msg.sender, pricePerCall, metadataURI);
    }

    function updateEndpoint(uint256 endpointId, uint256 newPrice, bool active) external {
        Endpoint storage ep = endpoints[endpointId];
        if (ep.provider != msg.sender) revert NotEndpointProvider();
        if (newPrice == 0) revert InvalidAmount();
        ep.pricePerCall = newPrice;
        ep.active = active;
        emit EndpointUpdated(endpointId, newPrice, active);
    }

    function grantAgentSession(
        address agent,
        uint256 budgetCap,
        uint256 maxPerCall,
        uint256 durationSeconds
    ) external {
        if (agent == address(0)) revert InvalidAddress();
        if (budgetCap == 0 || maxPerCall == 0 || durationSeconds == 0) revert InvalidAmount();
        uint256 expiresAt = block.timestamp + durationSeconds;
        agentSessions[msg.sender][agent] = AgentSession({
            owner: msg.sender,
            budgetCap: budgetCap,
            spent: 0,
            maxPerCall: maxPerCall,
            expiresAt: expiresAt,
            active: true
        });
        emit AgentSessionGranted(msg.sender, agent, budgetCap, maxPerCall, expiresAt);
    }

    function revokeAgentSession(address agent) external {
        agentSessions[msg.sender][agent].active = false;
        emit AgentSessionRevoked(msg.sender, agent);
    }

    function payDirect(bytes32 requestId, uint256 endpointId) external nonReentrant {
        if (processedRequests[requestId]) revert RequestAlreadyProcessed();
        Endpoint memory ep = endpoints[endpointId];
        if (!ep.active) revert EndpointNotActive();
        processedRequests[requestId] = true;
        tUSD8.safeTransferFrom(msg.sender, ep.provider, ep.pricePerCall);
        emit CallPaid(requestId, endpointId, msg.sender, msg.sender, ep.pricePerCall, false);
    }

    function payViaAgentSession(
        bytes32 requestId,
        uint256 endpointId,
        address sessionOwner
    ) external nonReentrant {
        if (processedRequests[requestId]) revert RequestAlreadyProcessed();
        Endpoint memory ep = endpoints[endpointId];
        if (!ep.active) revert EndpointNotActive();
        AgentSession storage session = agentSessions[sessionOwner][msg.sender];
        _validateAndConsumeSession(session, ep.pricePerCall);
        processedRequests[requestId] = true;
        tUSD8.safeTransferFrom(sessionOwner, ep.provider, ep.pricePerCall);
        emit CallPaid(requestId, endpointId, sessionOwner, msg.sender, ep.pricePerCall, true);
    }

    function lockEscrowViaAgent(
        bytes32 requestId,
        uint256 endpointId,
        address sessionOwner
    ) external nonReentrant {
        if (processedRequests[requestId]) revert RequestAlreadyProcessed();
        Endpoint memory ep = endpoints[endpointId];
        if (!ep.active) revert EndpointNotActive();
        AgentSession storage session = agentSessions[sessionOwner][msg.sender];
        _validateAndConsumeSession(session, ep.pricePerCall);
        processedRequests[requestId] = true;
        uint256 deadline = block.timestamp + ESCROW_TIMEOUT;
        escrows[requestId] = EscrowPayment({
            payer: sessionOwner,
            provider: ep.provider,
            endpointId: endpointId,
            amount: ep.pricePerCall,
            deadline: deadline,
            settled: false
        });
        tUSD8.safeTransferFrom(sessionOwner, address(this), ep.pricePerCall);
        emit EscrowLocked(requestId, endpointId, sessionOwner, ep.pricePerCall, deadline);
    }

    function releaseEscrow(bytes32 requestId) external nonReentrant {
        EscrowPayment storage esc = escrows[requestId];
        if (esc.amount == 0) revert EscrowNotFound();
        if (esc.settled) revert EscrowAlreadySettled();
        if (msg.sender != esc.payer && !agentSessions[esc.payer][msg.sender].active) {
            revert NotEscrowPayer();
        }
        esc.settled = true;
        tUSD8.safeTransfer(esc.provider, esc.amount);
        emit EscrowReleased(requestId, esc.provider, esc.amount);
    }

    function refundEscrow(bytes32 requestId) external nonReentrant {
        EscrowPayment storage esc = escrows[requestId];
        if (esc.amount == 0) revert EscrowNotFound();
        if (esc.settled) revert EscrowAlreadySettled();
        if (msg.sender != esc.payer) revert NotEscrowPayer();
        if (block.timestamp < esc.deadline) revert EscrowNotExpiredYet();
        esc.settled = true;
        tUSD8.safeTransfer(esc.payer, esc.amount);
        emit EscrowRefunded(requestId, esc.payer, esc.amount);
    }

    function _validateAndConsumeSession(AgentSession storage session, uint256 amount) internal {
        if (!session.active) revert SessionNotActive();
        if (block.timestamp > session.expiresAt) revert SessionExpired();
        if (amount > session.maxPerCall) revert ExceedsMaxPerCall();
        if (session.spent + amount > session.budgetCap) revert ExceedsSessionBudget();
        session.spent += amount;
    }

    function getRemainingSessionBudget(address owner, address agent) external view returns (uint256) {
        AgentSession memory session = agentSessions[owner][agent];
        if (!session.active || block.timestamp > session.expiresAt) return 0;
        return session.budgetCap - session.spent;
    }
}
